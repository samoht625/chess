import type { Square } from 'chess.js';
import { parseUci, piecesOf, playLine, type Step, turnOf } from '../lib/chess.ts';
import type { Color, Score, Tag } from '../lib/types.ts';
import { VERDICT_DEPTH } from './config.ts';
import * as L from './lesson.ts';
import * as N from './lines.ts';
import type { Live } from './live.ts';
import { type Arrow, type Drawing, type Mark, type MarkTone, NOTHING, type Tone } from './marks.ts';
import { endOf, type GameEnd, lossBetween, TAG_MARK } from './score.ts';
import type { Session } from './session.ts';
import { memo, sideName, swingOf, type Threat, threatsAfter } from './threats.ts';
import { type Grade, GRADE_MARK, isSound } from './verdict.ts';
import * as W from './walkthrough.ts';

export interface Chip {
  text: string;
  mark?: string;
  tone?: W.CaptionTone;
  /** The move a question asks for. */
  unknown?: boolean;
}

export interface Trail {
  kind: N.LineKind;
  anchor: string;
  chips: Chip[];
  at: number;
  /** Chips can be pressed. */
  active: boolean;
}

export interface View {
  fen: string;
  lastMove: { from: Square; to: Square } | null;
  check: Square | null;
  drawing: Drawing;
  awaiting: boolean;
  /** Whether pieces can be moved. */
  interactive: boolean;
  /** Touching the board takes back a try. */
  touchable: boolean;
  score: Score | null;
  end: GameEnd | null;
  thinking: boolean;
  caption: W.Caption;
  trail: Trail;
  /** Ply of the game the graph points at. */
  graphAt: number;
}

export const GRADE_TONE: Record<Grade, MarkTone> = { best: 'best', good: 'good', inaccuracy: 'slight', mistake: 'try', blunder: 'played' };
export const GRADE_CAPTION: Record<Grade, W.CaptionTone> = { best: 'top', good: 'fine', inaccuracy: 'slight', mistake: 'weak', blunder: 'bad' };

const squares = ({ from, to }: { from: string; to: string }) => ({ from: from as Square, to: to as Square });
const arrow = (step: Step, tone: Tone, extra: Partial<Arrow> = {}): Arrow => ({ ...squares(step.move), tone, ...extra });

function checkIn(step: { san: string; fen: string } | undefined): Square | null {
  if (!step || !/[+#]/.test(step.san)) return null;
  const turn = turnOf(step.fen);
  return piecesOf(step.fen).find((piece) => piece.type === 'k' && piece.color === turn)?.square ?? null;
}

const threatCache = memo<Threat[]>((key) => {
  const [fen, ...ucis] = key.split('|');
  const [step, ...ahead] = playLine(fen, ucis);
  return step ? threatsAfter(step, ahead) : [];
});

/** Threats after the move from `fen`, remembered per position and continuation. */
export const threatsFor = (fen: string, uci: string, ahead: string[]) => threatCache([fen, uci, ...ahead.slice(0, 4)].join('|'));

function draw(user: Color, parts: Partial<Drawing>, threats: Threat[] = []): Drawing {
  const drawing: Drawing = { arrows: [...(parts.arrows ?? [])], marks: [...(parts.marks ?? [])], rings: [...(parts.rings ?? [])], swing: parts.swing ?? null };
  for (const threat of threats) {
    const tone: Tone = threat.by === user ? 'best' : 'played';
    drawing.arrows.push({ ...squares(threat), tone, style: 'threat' });
    drawing.rings.push({ square: threat.to, tone });
    if (!threat.type) drawing.marks.push({ square: threat.to, tone, text: '#' });
  }
  return drawing;
}

const tagChip = (tag: Tag | undefined) => (tag ? { mark: TAG_MARK[tag], tone: W.TAG_TONE[tag] } : {});
const anchorName = (line: N.Line) => (line.kind === 'game' ? 'Start' : `Move ${W.moveNumber(line.path.length)}`);

function chipsOf(line: N.Line, extra: (index: number) => Partial<Chip> = () => ({})): Chip[] {
  return line.moves.map((move, i) => ({ text: W.numbered(line.path.length + i, move.san), ...extra(i) }));
}

function placed(step: { san: string; fen: string; uci: string } | undefined, fen: string) {
  return { fen, lastMove: step ? squares(parseUci(step.uci)) : null, check: checkIn(step), end: endOf(fen) };
}

/** What the engine sees ahead of the position shown. */
function liveAhead(live: Live | undefined): string[] {
  return live?.ready ? (live.lines[0]?.pv ?? []) : [];
}

function nextArrow(session: Session, fen: string, live: Live | undefined): Arrow[] {
  const uci = live && (live.depth >= VERDICT_DEPTH || live.done) ? live.lines[0]?.pv[0] : undefined;
  if (!uci) return [];
  return [{ ...squares(parseUci(uci)), tone: turnOf(fen) === session.user ? 'best' : 'played' }];
}

function exploreView(session: Session, nav: N.Nav, lesson: L.Lesson | null): View {
  const { line, at } = nav;
  const { user, opponent } = session;
  const fen = N.fenOf(nav);
  const step = N.moveOf(nav);
  const live = session.live.get(fen);
  const end = endOf(fen);
  const ready = Boolean(live?.ready);
  const ply = N.plyOfCursor(nav) - 1;
  const verdict = step?.by === 'user' ? session.verdict(line, at) : null;
  const full = N.isFull(nav);

  const marks: Mark[] = [];
  let caption: W.Caption;
  let threats: Threat[] = [];
  if (!step) {
    caption = W.caption(`Move ${W.moveNumber(ply + 1)}`, `${sideName(fen)} to move. Play any move to explore.`);
  } else {
    const lead = W.numbered(ply, step.san);
    const ahead = N.atEnd(nav) ? liveAhead(live) : line.moves.slice(at).map((m) => m.uci);
    if (!end) threats = threatsFor(N.fenAt(line, at - 1), step.uci, ahead);
    if (step.by === 'user') {
      if (verdict) {
        marks.push({ square: step.move.to, tone: GRADE_TONE[verdict.grade], text: GRADE_MARK[verdict.grade] });
        caption = W.caption(lead, verdict.caption, isSound(verdict.grade) ? undefined : GRADE_MARK[verdict.grade], GRADE_CAPTION[verdict.grade]);
      } else caption = session.live.failed ? W.caption(lead, W.narrate(step, user, opponent)) : W.checking(lead);
    } else {
      const before = line.moves[at - 2];
      const retake = Boolean(step.move.captured && before?.move.captured && before.move.to === step.move.to);
      const evading = Boolean(before?.san.endsWith('+'));
      caption = W.caption(lead, [
        W.narrate(step, user, opponent, threats, retake, evading),
        W.narrate(step, user, opponent, [], retake, evading),
      ]);
    }
  }
  if (full) caption = W.caption(caption.lead, 'That is as far as this line goes.');

  const chips = chipsOf(line, (i) => {
    const move = line.moves[i];
    if (lesson && i === 0 && move.uci === lesson.record.uci) return tagChip(lesson.moment.tag);
    if (move.by !== 'user') return {};
    const v = i === at - 1 ? verdict : session.verdict(line, i + 1);
    return v && !isSound(v.grade) ? { mark: GRADE_MARK[v.grade], tone: GRADE_CAPTION[v.grade] } : {};
  });

  const left = nav.left!;
  return {
    ...placed(step ?? session.record.moves[line.path.length - 1], fen),
    drawing: draw(user, { arrows: full ? [] : nextArrow(session, fen, live), marks }, threats),
    awaiting: false,
    interactive: N.canGoOn(nav),
    touchable: false,
    score: ready ? live!.lines[0].score : null,
    thinking: !ready && !session.live.failed,
    caption,
    trail: { kind: 'yours', anchor: anchorName(line), chips, at, active: true },
    graphAt: lesson ? lesson.moment.ply + Math.min(left.at, 2) : left.at,
  };
}

function lessonView(session: Session, lesson: L.Lesson, state: L.LessonState): View {
  const { nav, phase, attempt } = state;
  if (N.exploring(nav)) return exploreView(session, nav, lesson);
  const { moment, opponent, user } = lesson;
  const { ply, tag } = moment;
  const anchor = anchorName(lesson.played);
  const playedChip: Chip = { text: W.numbered(ply, lesson.record.san), ...tagChip(tag) };
  const common = { touchable: false, thinking: false, awaiting: false };

  if (phase === 'reply' || phase === 'better') {
    const first = phase === 'reply';
    const kind: N.LineKind = first ? 'played' : 'better';
    const lead: Chip[] = first ? [playedChip] : [];
    if (attempt) {
      const words = L.tryWords(lesson, state);
      const label = W.numbered(ply + (first ? 1 : 0), attempt.step.san);
      const failed = attempt.outcome === 'fail';
      const reply = failed ? attempt.replyLine?.[0] : undefined;
      const chip: Chip = { text: label, ...(failed ? { mark: '?', tone: 'weak' as const } : {}) };
      const chips = [...lead, chip];
      if (reply && attempt.verdict?.reply) chips.push({ text: W.numbered(ply + 1, attempt.verdict.reply.san) });
      return {
        ...common,
        ...placed(attempt.step, attempt.step.fen),
        drawing: draw(user, {
          arrows: reply ? [{ ...squares(parseUci(reply)), tone: 'played', style: 'late' }] : [],
          marks: failed ? [{ square: attempt.step.move.to, tone: 'try', text: '?' }] : [],
        }),
        interactive: false,
        touchable: words !== null,
        score: attempt.after ?? null,
        thinking: words === null,
        caption: words?.caption ?? W.checking(label),
        trail: { kind: failed ? 'yours' : kind, anchor, chips, at: lead.length + 1, active: false },
        graphAt: ply + (first ? 1 : 0),
      };
    }
    const hint = L.hintFor(lesson, phase, state[phase].hints);
    const rings = hint?.square ? [{ square: hint.square, tone: 'nudge' as const }] : [];
    const played = lesson.played.moves[0];
    const chips = [...lead, { text: L.unknownChip(ply + (first ? 1 : 0)), unknown: true }];
    if (first) {
      return {
        ...common,
        ...placed(played, played.fen),
        drawing: draw(user, {
          arrows: [arrow(played, 'played', { made: true })],
          marks: [{ square: played.move.to, tone: 'played', text: TAG_MARK[tag] }],
          rings,
        }),
        awaiting: true,
        interactive: true,
        score: moment.after,
        caption: W.questionCaption(playedChip.text, played, tag, opponent),
        trail: { kind, anchor, chips, at: 1, active: false },
        graphAt: ply + 1,
      };
    }
    return {
      ...common,
      ...placed(undefined, lesson.fen),
      check: checkIn(lesson.previous),
      drawing: draw(user, { arrows: [arrow(played, 'played', { made: true, style: 'ghost' })], rings }),
      awaiting: true,
      interactive: true,
      score: moment.before,
      caption: W.anchorCaption(ply, lesson.fen),
      trail: { kind, anchor, chips, at: 0, active: false },
      graphAt: ply,
    };
  }

  const { line, at } = nav;
  const onPlayed = line.kind === 'played';
  const shown = onPlayed ? state.played : state.best;
  const step = N.moveOf(nav);
  const fen = N.fenOf(nav);
  const tone: Tone = onPlayed ? 'played' : 'best';
  const foundReply = state.reply.answer === 'clean' || state.reply.answer === 'helped';

  let drawing: Drawing;
  let caption: W.Caption;
  if (!step) {
    drawing = draw(user, { arrows: [arrow(line.moves[0], tone)] });
    caption = W.caption(
      anchor,
      `${sideName(fen)} to move. The arrow shows ${onPlayed ? 'the move you played' : state.best.own ? 'the move you found' : 'the better move'}.`,
    );
  } else {
    const index = at - 1;
    const marks: Mark[] = [];
    if (onPlayed && index === 0) marks.push({ square: step.move.to, tone: 'played', text: TAG_MARK[tag] });
    if (onPlayed && index === 1 && foundReply) marks.push({ square: step.move.to, tone: 'good', text: '✓' });
    if (!onPlayed && index === 0) marks.push({ square: step.move.to, tone: state.found === 'good' ? 'good' : 'best', text: '✓' });
    // Threats belong to the side the line is about.
    const theirs = (step.move.color === user) !== onPlayed;
    const threats = theirs ? threatsFor(N.fenAt(line, index), step.uci, line.moves.slice(at).map((m) => m.uci)) : [];
    const points = swingOf(step, user);
    drawing = draw(
      user,
      { arrows: [arrow(step, tone, { made: true })], marks, swing: points ? { square: step.move.to, points } : null },
      threats,
    );
    if (onPlayed) caption = W.playedCaption(shown.diagnosis, line.moves, index, ply, tag, shown.outcome, opponent);
    else if (shown.own && index === 0) caption = L.ownCaption(lesson, state);
    else caption = W.betterCaption(line.moves, index, ply, user, opponent, shown.diagnosis.strength?.caption ?? '', L.betterExtra(lesson));
  }

  return {
    ...common,
    ...placed(step ?? lesson.previous, fen),
    drawing,
    interactive: N.canGoOn(nav),
    score: at === 0 ? moment.before : shown.score,
    caption,
    trail: { kind: line.kind, anchor, chips: chipsOf(line, (i) => (onPlayed && i === 0 ? tagChip(tag) : {})), at, active: true },
    graphAt: ply + Math.min(at, onPlayed ? 2 : 1),
  };
}

/** The move after which the game was decided, if one stands out. */
function turningPoint(session: Session): number | null {
  const moments = session.review?.moments ?? [];
  let top = moments[0];
  for (const m of moments) if (lossBetween(m.before, m.after) > lossBetween(top.before, top.after)) top = m;
  return top && lossBetween(top.before, top.after) >= 15 ? W.moveNumber(top.ply) : null;
}

function gameView(session: Session): View {
  const { game: nav, place, autoplay } = session.state;
  if (N.exploring(nav)) return exploreView(session, nav, null);
  const { line, at } = nav;
  const { user, opponent, review } = session;
  const fen = N.fenOf(nav);
  const step = N.moveOf(nav);
  const last = at === line.moves.length;
  const browsing = place.kind === 'game';
  const live = browsing && !autoplay ? session.live.get(fen) : undefined;
  const end = endOf(fen);
  const threats = step && browsing && !autoplay && !end && live?.ready ? threatsFor(N.fenAt(line, at - 1), step.uci, liveAhead(live)) : [];

  let caption: W.Caption;
  if (!step) {
    caption = W.caption('Start', place.kind === 'waiting' ? 'The starting position.' : 'The starting position. White to move.');
  } else {
    const ply = at - 1;
    const lead = W.numbered(ply, step.san);
    if (place.kind === 'recap') {
      const turn = turningPoint(session);
      caption = W.caption(lead, turn ? `The final position. The game was decided on move ${turn}.` : 'The final position.');
    } else if (place.kind === 'waiting') {
      caption = W.caption(
        lead,
        review
          ? 'Your review is ready.'
          : last
            ? 'The final position. Step through the game while the review is prepared.'
            : W.narrate(step, user, opponent),
      );
    } else {
      const index = review!.moments.findIndex((m) => m.ply === ply);
      caption = W.gameCaption({
        step,
        ply,
        user,
        opponent,
        tag: session.tags.get(ply),
        lesson: index >= 0 ? index : undefined,
        preferred: review!.preferred?.[ply],
        threats,
      });
    }
  }

  const stored = review?.scores[at] ?? null;
  return {
    ...placed(step, fen),
    drawing: browsing ? draw(user, { arrows: nextArrow(session, fen, live) }, threats) : NOTHING,
    awaiting: false,
    interactive: browsing && !end,
    touchable: false,
    score: stored ?? (live?.ready ? live.lines[0].score : null),
    thinking: false,
    caption,
    trail: { kind: 'game', anchor: 'Start', chips: chipsOf(line, (i) => tagChip(session.tags.get(i))), at, active: place.kind !== 'recap' },
    graphAt: at,
  };
}

export function viewOf(session: Session): View {
  const open = session.lesson;
  return open ? lessonView(session, open.lesson, open.state) : gameView(session);
}
