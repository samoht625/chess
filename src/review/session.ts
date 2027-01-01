import { playLine, type Step, turnOf } from '../lib/chess.ts';
import { type Sound, soundFor } from '../lib/sound.ts';
import type { Color, GameRecord, LessonResult, Review, Score, Tag } from '../lib/types.ts';
import { opponentName } from './analyze.ts';
import { LIVE_DEBOUNCE_MS } from './config.ts';
import * as L from './lesson.ts';
import * as N from './lines.ts';
import { type Live, LiveSearch, type Position, type Searcher } from './live.ts';
import { allFinished } from './recap.ts';
import { flip, lossBetween, tagForLoss } from './score.ts';
import { type Baseline, goodMoves, type Verdict, verdictOn } from './verdict.ts';

export type Place = { kind: 'waiting' } | { kind: 'lesson'; index: number } | { kind: 'recap' } | { kind: 'game' };

export interface SessionState {
  place: Place;
  lessons: (L.LessonState | undefined)[];
  game: N.Nav;
  /** Autoplay through the game is on. */
  autoplay: boolean;
  /** Waiting for the engine's move past the end of a line. */
  extending: boolean;
}

export interface SessionHooks {
  sound: (sound: Sound) => void;
  /** What the player's own doing in the review feels like. */
  feel?: (moment: 'step' | 'answer' | 'found') => void;
  onResult: (index: number, result: LessonResult) => void;
  onReviewed: (at: number) => void;
}

const STEP_MS = 1200;
const LEAD_IN_MS = 420;

const positionOf = (cursor: N.Cursor): Position => ({ fen: N.fenOf(cursor), path: N.pathAt(cursor.line, cursor.at) });

/** Everything that happens in one open review. */
export class Session {
  readonly user: Color;
  readonly opponent: string;
  readonly live: LiveSearch;
  record: GameRecord;
  review: Review | undefined;
  lessons: L.Lesson[] = [];
  tags = new Map<number, Tag>();
  state: SessionState;
  private hooks: SessionHooks;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private verdicts = new Map<string, { live: Live; base: Live | undefined; verdict: Verdict }>();
  private closed = false;

  constructor(record: GameRecord, engine: Searcher, hooks: SessionHooks, liveMs?: number) {
    this.record = record;
    this.user = record.color;
    this.opponent = opponentName(record);
    this.hooks = hooks;
    this.live = new LiveSearch(engine, this.user, liveMs);
    const game = N.gameLine(record.moves.map((move) => move.uci));
    this.state = { place: { kind: 'waiting' }, lessons: [], game: N.open(game, record.moves.length), autoplay: false, extending: false };
    if (record.review) {
      this.load(record.review);
      this.state = { ...this.state, ...this.enter(this.firstPlace()) };
    }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  snapshot = () => this.state;

  /** Starts whatever search the opening screen needs. */
  start() {
    this.closed = false;
    this.sync();
  }

  close() {
    this.closed = true;
    this.stopAutoplay();
    this.live.watch(null);
  }

  private load(review: Review) {
    this.review = review;
    this.lessons = review.moments.map((moment, i) => L.buildLesson(this.record.moves, moment, i, this.user, this.opponent));
    const first = this.user === 'w' ? 0 : 1;
    for (let ply = first; ply < this.record.moves.length; ply += 2) {
      const tag = review.scores[ply + 1] && tagForLoss(lossBetween(review.scores[ply], review.scores[ply + 1]));
      if (tag) this.tags.set(ply, tag);
    }
    for (const { ply, tag } of review.moments) this.tags.set(ply, tag);
  }

  private firstPlace(): Place {
    return this.lessons.length ? { kind: 'lesson', index: 0 } : { kind: 'recap' };
  }

  /** The saved record changed, perhaps because its review arrived. */
  update(record: GameRecord) {
    this.record = record;
    if (this.review || !record.review) return;
    this.load(record.review);
    const atEnd = this.state.game.at === record.moves.length && !this.state.autoplay;
    if (atEnd) this.go(this.firstPlace());
    else this.set({});
  }

  private set(patch: Partial<SessionState>) {
    if (this.closed) return;
    this.state = { ...this.state, ...patch };
    this.sync();
    for (const listener of this.listeners) listener();
  }

  /* ---------- Reading ---------- */

  get lesson(): { lesson: L.Lesson; state: L.LessonState } | null {
    const { place, lessons } = this.state;
    if (place.kind !== 'lesson') return null;
    return { lesson: this.lessons[place.index], state: lessons[place.index]! };
  }

  get nav(): N.Nav {
    return this.lesson?.state.nav ?? this.state.game;
  }

  isFinished(index: number) {
    return Boolean(this.record.lessons?.[index]) || (this.lessons[index]?.forced ?? false);
  }

  /** The search made when the lesson opened. */
  opening(lesson: L.Lesson): Live | undefined {
    return this.live.finished(lesson.fen);
  }

  baseline(lesson: L.Lesson): Baseline {
    return L.lessonBaseline(lesson, this.opening(lesson)?.lines[0] ?? null);
  }

  /** Other good moves found when the lesson opened, in SAN. */
  alsoGood(lesson: L.Lesson, except: string[]): string[] {
    const found = this.opening(lesson);
    if (!found) return [];
    return goodMoves(found.lines)
      .map((line) => line.pv[0])
      .filter((uci) => uci && uci !== lesson.record.uci && !except.includes(uci))
      .map((uci) => playLine(lesson.fen, [uci])[0]?.san)
      .filter(Boolean);
  }

  several(lesson: L.Lesson): boolean {
    const found = this.opening(lesson);
    return Boolean(found && goodMoves(found.lines).filter((line) => line.pv[0] !== lesson.record.uci).length >= 2);
  }

  /** The stored score and line for a position on one of the lesson's lines. */
  private stored(cursor: N.Cursor): { score: Score; line: string[] } | null {
    const open = this.lesson;
    if (open) {
      const { lesson, state } = open;
      const path = N.pathAt(cursor.line, cursor.at);
      const depth = path.length - lesson.path.length;
      for (const shown of [state.played, state.best]) {
        const { moves, kind } = shown.line;
        if (depth < 0 || depth > moves.length) continue;
        if (!moves.slice(0, depth).every((move, i) => move.uci === path[lesson.path.length + i])) continue;
        if (depth === 0 && kind === 'played') continue;
        const line = moves.slice(depth).map((move) => move.uci);
        return { score: depth === 0 ? lesson.moment.before : shown.score, line };
      }
      return null;
    }
    const ply = cursor.line.path.length + cursor.at;
    const onGame = cursor.line.kind === 'game' || cursor.at === 0;
    const score = onGame ? this.review?.scores[ply] : undefined;
    return score ? { score, line: [] } : null;
  }

  /** The verdict on the move `at` moves into a line, once the engine knows enough. */
  verdict(line: N.Line, at: number): Verdict | null {
    const move = line.moves[at - 1];
    if (!move) return null;
    const live = this.live.get(move.fen);
    if (!live?.ready || !live.lines[0]) return null;
    const from = N.fenAt(line, at - 1);
    const searched = this.live.finished(from) ?? (this.live.get(from)?.ready ? this.live.get(from) : undefined);
    const key = `${from}|${move.uci}`;
    const known = this.verdicts.get(key);
    if (known && known.live === live && known.base === searched) return known.verdict;

    const stored = this.stored({ line, at: at - 1 });
    const turn = (score: Score) => (turnOf(from) === this.user ? score : flip(score));
    const after = turn(live.lines[0].score);
    let base: Baseline;
    if (searched?.lines[0]) base = { score: turn(searched.lines[0].score), line: searched.lines[0].pv };
    else if (stored) base = { score: turn(stored.score), line: stored.line };
    else base = { score: after, line: [] };
    const verdict = verdictOn({
      fen: from,
      move: move.uci,
      base,
      after,
      replyLine: live.lines[0].pv,
      user: this.user,
      opponent: this.opponent,
      previous: at > 1 ? line.moves[at - 2] : this.record.moves[line.path.length - 1],
    });
    if (this.verdicts.size > 400) this.verdicts.clear();
    this.verdicts.set(key, { live, base: searched, verdict });
    return verdict;
  }

  /* ---------- Engine ---------- */

  private sync() {
    if (this.closed) return;
    const { place, autoplay, extending } = this.state;
    const open = this.lesson;
    if (extending) return;
    if (open) {
      const { lesson, state } = open;
      if (L.isChecking(state)) return;
      if (N.exploring(state.nav)) return this.live.watch(positionOf(state.nav));
      // The one search a lesson makes on its own, for fresh scores to judge tries against.
      if (state.phase !== 'result' && !this.opening(lesson) && !this.live.failed) {
        return this.live.watch({ fen: lesson.fen, path: lesson.path }, 0);
      }
      return this.live.watch(null);
    }
    if (place.kind === 'game' && !autoplay) return this.live.watch(positionOf(this.state.game), LIVE_DEBOUNCE_MS);
    this.live.watch(null);
  }

  pause(hidden: boolean) {
    this.live.pause(hidden);
    if (!hidden) this.sync();
  }

  retryEngine() {
    this.live.retry();
    this.sync();
  }

  /* ---------- Places ---------- */

  private enter(place: Place, count?: number): Partial<SessionState> {
    const patch: Partial<SessionState> = { place, autoplay: false, extending: false };
    const lessons = [...this.state.lessons];
    const current = this.state.place;
    // Leaving a place ends exploring there.
    if (current.kind === 'lesson' && lessons[current.index]) {
      let left = L.abandon(L.comeBack(lessons[current.index]!));
      left = L.revisit(left);
      lessons[current.index] = left;
    }
    let game = N.leave(this.state.game);
    if (place.kind === 'lesson') lessons[place.index] ??= L.startLesson(this.lessons[place.index], this.record.lessons?.[place.index]);
    if (place.kind === 'game') {
      const from = current.kind === 'lesson' ? this.lessons[current.index].moment.ply + 1 : game.at;
      game = N.seek(game, count ?? (current.kind === 'recap' ? game.line.moves.length : from));
    }
    if (place.kind === 'recap') {
      game = N.seek(game, game.line.moves.length);
      if (this.review && !this.record.reviewed && allFinished(this.review, this.record.lessons, (i) => this.lessons[i].forced)) {
        const at = Date.now();
        this.record = { ...this.record, reviewed: at };
        queueMicrotask(() => this.hooks.onReviewed(at));
      }
    }
    return { ...patch, lessons, game };
  }

  go(place: Place, count?: number) {
    const current = this.state.place;
    if (!this.review) return;
    if (place.kind === 'lesson' && !this.lessons[place.index]) return;
    if (place.kind === current.kind && (place.kind !== 'lesson' || (current.kind === 'lesson' && current.index === place.index))) {
      if (place.kind === 'game' && count !== undefined) {
        this.stopAutoplay();
        const next = N.seek(N.leave(this.state.game), count);
        if (next.at !== this.state.game.at || next.line !== this.state.game.line) this.hooks.feel?.('step');
        this.set({ game: next, autoplay: false });
      }
      return;
    }
    this.stopAutoplay();
    this.set(this.enter(place, count));
  }

  begin() {
    this.go(this.firstPlace());
  }

  nextLesson() {
    const { place } = this.state;
    if (place.kind !== 'lesson') return;
    this.go(place.index + 1 < this.lessons.length ? { kind: 'lesson', index: place.index + 1 } : { kind: 'recap' });
  }

  /* ---------- Lessons ---------- */

  private change(index: number, next: L.LessonState) {
    const before = this.state.lessons[index];
    if (!before || before === next) return;
    const lessons = [...this.state.lessons];
    lessons[index] = next;
    if (before.phase !== 'result' && next.phase === 'result') {
      const result = L.resultOf(this.lessons[index], next, Date.now());
      if (result && !this.record.lessons?.[index]) {
        const saved = [...(this.record.lessons ?? [])];
        saved[index] = result;
        this.record = { ...this.record, lessons: saved };
        this.hooks.onResult(index, result);
      }
    }
    this.set({ lessons, extending: false });
  }

  private act(fn: (state: L.LessonState, lesson: L.Lesson) => L.LessonState) {
    const open = this.lesson;
    if (open) this.change(open.lesson.index, fn(open.state, open.lesson));
  }

  private heard(before: L.LessonState, after: L.LessonState) {
    if (after.phase !== before.phase) {
      this.hooks.sound('found');
      this.hooks.feel?.('found');
    } else if (after.attempt?.outcome) this.hooks.sound('miss');
  }

  hint = () => this.act(L.addHint);
  retry = () => this.act(L.retry);
  seeLine = () => this.act(L.seeLine);
  restart = () => this.act((state, lesson) => L.restart(lesson, state));
  toBetter = () => this.act(L.toBetter);

  showMe = () =>
    this.act((state) => {
      const next = L.showMe(state);
      if (next !== state) {
        this.hooks.sound(soundFor(N.moveOf(next.nav)!.san));
        this.hooks.feel?.('step');
      }
      return next;
    });

  choose = (which: 'played' | 'better') => this.act((state) => L.choose(state, which));

  /* ---------- The board ---------- */

  private move(nav: N.Nav) {
    const open = this.lesson;
    if (open) this.change(open.lesson.index, nav === open.state.nav ? open.state : { ...open.state, nav });
    else {
      this.stopAutoplay();
      this.set({ game: nav, autoplay: false });
    }
  }

  /** Whether moves on the board are free, as opposed to answers or nothing. */
  get free(): boolean {
    const open = this.lesson;
    if (open) return N.exploring(open.state.nav) || open.state.phase === 'punish' || open.state.phase === 'result';
    return this.state.place.kind === 'game';
  }

  play = (uci: string) => {
    const open = this.lesson;
    if (open && L.isOpen(open.state) && !N.exploring(open.state.nav)) return this.answer(open.lesson, open.state, uci);
    if (!this.free) return;
    const next = N.play(this.nav, uci);
    if (next === this.nav) return;
    this.hooks.sound(soundFor(N.moveOf(next)!.san));
    this.hooks.feel?.('answer');
    this.move(next);
  };

  /** Plays the first move of one of the engine's lines. */
  follow = (uci: string) => {
    if (!this.free) return;
    const next = N.explore(this.nav, [uci], ['engine']);
    if (next === this.nav) return;
    this.hooks.sound(soundFor(N.moveOf(next)!.san));
    this.hooks.feel?.('step');
    this.move(next);
  };

  private answer(lesson: L.Lesson, state: L.LessonState, uci: string) {
    const next = L.answer(lesson, state, uci);
    if (next === state) return;
    if (next.repeated) {
      this.change(lesson.index, next);
      return;
    }
    const step: Step = next.attempt?.step ?? N.moveOf(next.nav)!;
    this.hooks.sound(soundFor(step.san));
    if (next.phase === state.phase) this.hooks.feel?.('answer');
    this.heard(state, next);
    const base = this.baseline(lesson);
    this.change(lesson.index, next);
    if (!L.isChecking(next)) return;

    const path = [...lesson.path, ...(state.phase === 'reply' ? [lesson.record.uci] : []), uci];
    const current = () => (this.state.lessons[lesson.index] === next ? next : null);
    this.live.check({ fen: step.fen, path }).then(
      (live) => {
        if (!current()) return;
        const settled = L.settle(lesson, next, live.lines[0].score, live.lines[0].pv, base);
        this.heard(next, settled);
        this.change(lesson.index, settled);
      },
      () => {
        if (current()) this.change(lesson.index, L.abandon(next));
      },
    );
  }

  /* ---------- Stepping ---------- */

  get canStep(): boolean {
    const { place } = this.state;
    if (place.kind === 'recap') return false;
    return place.kind !== 'lesson' || this.free;
  }

  seek = (at: number) => {
    if (!this.canStep) return;
    const { nav } = this;
    const next = N.seek(nav, at);
    if (next.at === nav.at) return;
    if (next.at === nav.at + 1) this.hooks.sound(soundFor(N.moveOf(next)!.san));
    this.hooks.feel?.('step');
    this.move(next);
  };

  back = () => this.seek(this.nav.at - 1);
  reset = () => this.seek(0);

  /** Whether forward has anywhere to go. */
  get canForward(): boolean {
    if (!this.canStep) return false;
    const { nav } = this;
    if (!N.atEnd(nav)) return true;
    return this.extends && N.canGoOn(nav) && !this.state.extending;
  }

  private get extends(): boolean {
    return this.lesson?.state.phase === 'result' && !N.exploring(this.nav);
  }

  forward = () => {
    if (!this.canForward) return;
    const { nav } = this;
    if (!N.atEnd(nav)) return this.seek(nav.at + 1);
    // Past the end of a stored line, the engine carries on.
    this.set({ extending: true });
    this.live.best(positionOf(nav)).then(
      (uci) => {
        if (this.nav !== nav || !this.state.extending) return;
        this.set({ extending: false });
        if (uci) this.follow(uci);
      },
      () => this.set({ extending: false }),
    );
  };

  /** The engine's move for the position shown, once known. */
  engineMove(): Step | null {
    const fen = N.fenOf(this.nav);
    if (!N.canGoOn(this.nav)) return null;
    const live = this.live.get(fen);
    const uci = live?.ready ? live.lines[0]?.pv[0] : undefined;
    return uci ? (playLine(fen, [uci])[0] ?? null) : null;
  }

  playEngine = () => {
    const step = this.engineMove();
    if (step) this.follow(step.uci);
  };

  comeBack = () => {
    if (N.exploring(this.nav)) this.move(N.leave(this.nav));
  };

  /* ---------- Autoplay ---------- */

  private stopAutoplay() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  toggleAutoplay = () => {
    if (this.state.autoplay) {
      this.stopAutoplay();
      return this.set({ autoplay: false });
    }
    const game = N.leave(this.state.game);
    const last = game.line.moves.length;
    if (!last) return;
    const tick = () => {
      const now = this.state.game;
      const next = N.forward(now);
      this.hooks.sound(soundFor(N.moveOf(next)!.san));
      const more = next.at < last;
      this.set({ game: next, autoplay: more });
      this.timer = more ? setTimeout(tick, STEP_MS) : null;
    };
    if (game.at >= last) {
      this.set({ game: N.reset(game), autoplay: true });
      this.timer = setTimeout(tick, LEAD_IN_MS);
    } else tick();
  };
}
