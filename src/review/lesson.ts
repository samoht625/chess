import type { Square } from 'chess.js';
import { moveLabel, other, PIECE_NAME, playLine, START_FEN, type Step, VALUE } from '../lib/chess.ts';
import type { Answer, Color, LessonResult, Moment, MoveRecord, Score } from '../lib/types.ts';
import { BEHIND } from './config.ts';
import { betterOutcome, brief, type Diagnosis, diagnose, playedOutcome, shownLine, shownReplies, type StrengthKind } from './explain.ts';
import { explore, type Line, leave, makeLine, type Nav, open, switchTo } from './lines.ts';
import { lossBetween, mateIn, standingAfter, winPercent } from './score.ts';
import { board, isCheck, isMate, named, takenSquare, targetWords, threatsAfter, threatWords } from './threats.ts';
import { acceptsReply, type Baseline, judgeTry, type TryResult, type Verdict, verdictOn } from './verdict.ts';
import { type Caption, caption, numbered } from './walkthrough.ts';

/* ---------- What a lesson is made of ---------- */

export interface Lesson {
  index: number;
  moment: Moment;
  user: Color;
  opponent: string;
  /** The position before his move. */
  fen: string;
  path: string[];
  record: MoveRecord;
  previous: MoveRecord | undefined;
  /** The reply the opponent played in the game. */
  actual: MoveRecord | undefined;
  diagnosis: Diagnosis;
  played: Line;
  better: Line;
  /** Question 1 is asked. */
  asksReply: boolean;
  /** There was only one legal move, so there is nothing to find. */
  forced: boolean;
}

export function buildLesson(moves: MoveRecord[], moment: Moment, index: number, user: Color, opponent: string): Lesson {
  const { ply } = moment;
  const fen = moves[ply - 1]?.fen ?? START_FEN;
  const path = moves.slice(0, ply).map((move) => move.uci);
  const record = moves[ply];
  const actual = moves[ply + 1];
  const diagnosis = diagnose({
    fen,
    move: record.uci,
    before: moment.before,
    after: moment.after,
    drop: lossBetween(moment.before, moment.after),
    bestLine: moment.bestLine,
    replyLine: moment.refutationLine,
    previous: moves[ply - 1],
    actualReply: actual?.uci,
    opponent,
    known: moment.pattern,
  })!;
  const legal = new Set(board(fen).moves({ verbose: true }).map((move) => move.from + move.to));
  return {
    index,
    moment,
    user,
    opponent,
    fen,
    path,
    record,
    previous: moves[ply - 1],
    actual,
    diagnosis,
    played: makeLine('played', fen, path, [record.uci, ...moment.refutationLine]),
    better: makeLine('better', fen, path, moment.bestLine),
    asksReply: moment.kind === 'punished' && moment.refutationLine.length > 0,
    forced: legal.size <= 1,
  };
}

/* ---------- Questions ---------- */

export interface Question {
  above: string;
  ask: string;
  below: string;
}

const withBehind = (lesson: Lesson, above: string) =>
  winPercent(lesson.moment.before) < BEHIND ? `${above} You were already behind here.` : above;

const foundInGame = (lesson: Lesson) => lesson.actual?.uci === lesson.moment.refutationLine[0];

export function replyQuestion(lesson: Lesson): Question {
  const { opponent, diagnosis, actual, user } = lesson;
  const move = `**${numbered(lesson.moment.ply, lesson.record.san)}**`;
  const below = `Move a ${other(user) === 'b' ? 'black' : 'white'} piece on the board.`;
  const { captured } = diagnosis.played.move;
  if (foundInGame(lesson)) {
    return {
      above: withBehind(lesson, `You played ${move}${captured ? ` and won a ${PIECE_NAME[captured]}` : ''}.`),
      ask: `How did ${opponent} punish it?`,
      below,
    };
  }
  if (!actual) {
    return { above: withBehind(lesson, `You played ${move}.`), ask: `What was ${opponent}’s best reply? Can you find it?`, below };
  }
  return {
    above: withBehind(lesson, `You played ${move}. ${opponent} answered ${actual.san}.`),
    ask: `${opponent} missed the best reply. Can you find it?`,
    below,
  };
}

export function betterQuestion(lesson: Lesson, several: boolean): Question {
  const { moment, record } = lesson;
  const move = `You played **${numbered(moment.ply, record.san)}**.`;
  const below = 'Play it on the board.';
  if (moment.kind === 'missed') {
    const ask =
      moment.pattern !== 'missed-mate'
        ? 'There was something much stronger. Find it.'
        : mateIn(moment.before) === 1
          ? 'There was a checkmate here. Find it.'
          : 'There was a forced mate here. Find the first move.';
    return { above: withBehind(lesson, move), ask, below };
  }
  return {
    above: withBehind(lesson, lesson.asksReply ? 'Take it back.' : move),
    ask: `Find a better move than ${record.san}.`,
    below: several ? `${below} More than one move works here.` : below,
  };
}

/* ---------- Hints ---------- */

export function replyHint(lesson: Lesson): string {
  const d = lesson.diagnosis;
  const reply = d.reply!;
  if (lesson.moment.pattern === 'fork') return 'Look for one move that attacks two things.';
  if (lesson.moment.pattern === 'walked-into-mate') return 'Look at the checks.';
  if (reply.move.captured) {
    if (d.capture && d.capture.index > 0 && d.pattern !== 'missed-their-tactic') return 'Something of yours is no longer protected. What?';
    return takenSquare(reply.move) === d.played.move.to ? 'Is the piece you just moved safe?' : 'Something of yours is no longer protected. What?';
  }
  return 'Look at checks and captures.';
}

const BETTER_HINTS: Record<StrengthKind, string> = {
  castle: 'What has your king not done yet?',
  escape: 'One of your pieces is under attack. Which?',
  protect: 'Something of yours needs a guard.',
  recapture: 'Something was just taken.',
  free: 'One of their pieces has no guard.',
  fork: 'Look for a move that attacks two things.',
  force: 'Look at checks and captures.',
  capture: 'Look at checks and captures.',
  mate: 'Look at the checks.',
  check: 'Is there a check that helps?',
  attack: 'Can you attack something and gain time?',
  deny: 'Can you keep their piece off the square it wants?',
  develop: 'Which piece has not moved yet?',
  centre: 'Think about the centre.',
  king: 'Your king can fight now.',
  other: 'Which of your pieces is doing the least?',
};

export function betterHint(lesson: Lesson): string {
  const d = lesson.diagnosis;
  const kind = d.strength?.kind ?? 'other';
  const { captured, to } = d.played.move;
  const unsafe = captured && lesson.moment.kind === 'punished' && !d.best?.move.captured;
  return unsafe ? `The ${named(captured, to)} is not going anywhere. ${BETTER_HINTS[kind]}` : BETTER_HINTS[kind];
}

export interface Hint {
  text: string;
  /** The piece the second hint rings. */
  square: Square | null;
}

export function hintFor(lesson: Lesson, question: 'reply' | 'better', level: number): Hint | null {
  if (level <= 0) return null;
  if (level === 1) return { text: question === 'reply' ? replyHint(lesson) : betterHint(lesson), square: null };
  const { move } = question === 'reply' ? lesson.played.moves[1] : lesson.better.moves[0];
  return { text: `It is a move with this ${PIECE_NAME[move.piece]}.`, square: move.from };
}

/* ---------- When question 1 is answered ---------- */

/** One of the lesson's two lines as shown: the stored one, or the one that follows his own accepted answer. */
export interface Shown {
  line: Line;
  diagnosis: Diagnosis;
  /** His own answer, when it differs from the stored one. */
  own: boolean;
  score: Score;
  outcome: string;
}

export const storedPlayed = (lesson: Lesson): Shown => ({
  line: lesson.played,
  diagnosis: lesson.diagnosis,
  own: false,
  score: lesson.moment.after,
  outcome: lesson.moment.playedOutcome,
});

export const storedBetter = (lesson: Lesson): Shown => ({
  line: lesson.better,
  diagnosis: lesson.diagnosis,
  own: false,
  score: lesson.moment.before,
  outcome: lesson.moment.betterOutcome,
});

export function replyHeadline(d: Diagnosis): string {
  const reply = d.reply!;
  if (isMate(reply.san)) return 'That’s checkmate.';
  if (d.pattern === 'walked-into-mate') return 'That starts a forced mate.';
  if (d.pattern === 'fork') return 'That’s the fork.';
  if (reply.move.captured && (!d.capture || d.capture.index === 0)) return `That wins the ${PIECE_NAME[reply.move.captured]}.`;
  if (isCheck(reply.san)) return 'That check hurts.';
  return 'That’s the move.';
}

export function replyBody(lesson: Lesson, shown: Shown): string {
  const { opponent, actual } = lesson;
  const what = shown.own ? shown.diagnosis.happened : lesson.moment.happened;
  const reply = shown.line.moves[1].uci;
  if (!actual) return what;
  if (actual.uci === reply) return `${what} ${opponent} found it in the game too.`;
  if (shown.own && foundInGame(lesson)) return `${what} In the game ${opponent} played ${actual.san}.`;
  return `${what} ${opponent} missed it and played ${actual.san}.`;
}

/** "Down a knight for a pawn" becomes "A knight for a pawn." */
export function costHeadline(outcome: string): string {
  const words = outcome.startsWith('Down ') ? outcome.slice(5) : outcome;
  return `${words[0].toUpperCase()}${words.slice(1)}.`;
}

const COST_MAX = 100;
const shortest = (options: string[]) => options.find((o) => o.length <= COST_MAX) ?? options[options.length - 1];

/** One sentence on how the punishing line cost him. */
export function costSentence(lesson: Lesson, shown: Shown): string {
  const d = shown.diagnosis;
  const { played, reply, replies } = d;
  const { opponent } = lesson;
  if (!reply) return `${played.san} gave ground away.`;
  const trade = brief(d.lossTrade);
  if (d.pattern === 'walked-into-mate') {
    const end = replies[replies.length - 1];
    if (isMate(reply.san)) return shortest([`After ${played.san}, nothing stops ${reply.san} from ending the game.`]);
    return shortest([
      isMate(end.san)
        ? `After ${played.san}, ${reply.san} forces mate, and ${end.san} finishes it.`
        : `After ${played.san}, ${reply.san} starts a forced mate in ${mateIn(d.after)}.`,
      `${reply.san} starts a forced mate.`,
    ]);
  }
  const last = [...replies].reverse().find(({ move }) => move.captured && move.color !== d.color);
  if (d.pattern === 'fork' && last) {
    return shortest([
      `${reply.san} hit ${targetWords(d.targets)} at once, and ${last.san} collected ${d.lossThing}.`,
      `${reply.san} hit two things at once, and ${last.san} collected ${d.lossThing}.`,
    ]);
  }
  const { capture } = d;
  // When more goes later, the first capture alone does not explain the headline.
  if (capture && d.pattern !== 'missed-their-tactic' && last && last !== capture.step && d.loss > VALUE[capture.type]) {
    const first = `the ${PIECE_NAME[capture.type]}`;
    return shortest([
      `${capture.step.san} won the ${named(capture.type, capture.square)}, and by ${last.san} ${opponent} had won ${trade}.`,
      `${capture.step.san} won ${first}, and more followed.`,
    ]);
  }
  if (capture && d.pattern === 'took-defended' && played.move.captured) {
    return shortest([
      `${played.san} won a ${PIECE_NAME[played.move.captured]} for one move, then ${reply.san} took back.`,
      `${reply.san} took back.`,
    ]);
  }
  if (capture && d.pattern === 'hung-piece') {
    return shortest([`${played.san} put the ${PIECE_NAME[capture.type]} where ${reply.san} could take it.`]);
  }
  if (capture && d.pattern === 'removed-guard') {
    const where = named(capture.type, capture.square);
    if (last && last !== capture.step && VALUE[last.move.captured!] > VALUE[capture.type]) {
      return shortest([
        `${capture.step.san} won the unguarded ${where}, and then ${last.san} took the ${PIECE_NAME[last.move.captured!]}.`,
        `${capture.step.san} won the ${where}, and ${last.san} followed.`,
      ]);
    }
    return shortest([
      `With the ${PIECE_NAME[played.move.piece]} gone from ${played.move.from}, ${capture.step.san} won the ${where}.`,
      `${capture.step.san} won the ${where}.`,
    ]);
  }
  if (capture && (d.pattern === 'ignored-threat' || d.pattern === 'opened-line')) {
    return shortest([`${played.san} left ${opponent} free to win the ${named(capture.type, capture.square)} with ${capture.step.san}.`, `${capture.step.san} won the ${PIECE_NAME[capture.type]}.`]);
  }
  if (last && last !== reply) {
    return shortest([`${reply.san} set it up, and by ${last.san} ${opponent} had won ${trade}.`, `${reply.san} won ${trade} by force.`]);
  }
  if (d.loss >= 1) return shortest([`After ${played.san}, ${reply.san} won ${trade}.`]);
  return shortest([`After ${played.san}, ${reply.san} gave ${opponent} the better game.`]);
}

export const invite = (shown: Shown) =>
  shown.line.moves.length > 2 ? 'You can try any other defence on the board.' : 'You can try any defence on the board.';

/* ---------- State ---------- */

export type Phase = 'reply' | 'punish' | 'better' | 'result';

export interface Attempt {
  hints: number;
  tries: number;
  misses: number;
  answer: Answer | null;
}

export interface Try {
  step: Step;
  /** Null while the engine checks it. */
  outcome: Exclude<TryResult, 'best' | 'good' | 'repeat'> | 'weak' | 'actual' | null;
  after?: Score;
  replyLine?: string[];
  verdict?: Verdict;
}

export interface LessonState {
  phase: Phase;
  nav: Nav;
  reply: Attempt;
  better: Attempt;
  /** A try on the board that was not accepted, or is being checked. */
  attempt: Try | null;
  /** He repeated the move from the game. */
  repeated: boolean;
  played: Shown;
  best: Shown;
  /** How question 2 ended. */
  found: 'best' | 'good' | 'shown' | null;
  /** Opened again after it was finished. */
  revisited: boolean;
}

const fresh = (): Attempt => ({ hints: 0, tries: 0, misses: 0, answer: null });

export function startLesson(lesson: Lesson, saved?: LessonResult | null): LessonState {
  const base: LessonState = {
    phase: lesson.asksReply ? 'reply' : 'better',
    nav: lesson.asksReply ? open(lesson.played, 1) : open(lesson.better, 0),
    reply: fresh(),
    better: fresh(),
    attempt: null,
    repeated: false,
    played: storedPlayed(lesson),
    best: storedBetter(lesson),
    found: null,
    revisited: false,
  };
  if (saved) {
    return {
      ...base,
      phase: 'result',
      nav: open(lesson.better, 1),
      reply: { ...fresh(), answer: saved.reply ?? null },
      better: { ...fresh(), answer: saved.better },
      found: saved.better === 'shown' ? 'shown' : 'best',
      revisited: true,
    };
  }
  if (lesson.forced) return { ...base, phase: 'result', nav: open(lesson.better, 1), found: 'shown' };
  return base;
}

export const scoreAnswer = ({ hints, misses }: Attempt): Answer => (hints || misses ? 'helped' : 'clean');

const asking = (state: LessonState): 'reply' | 'better' | null =>
  state.phase === 'reply' || state.phase === 'better' ? state.phase : null;

export const isChecking = (state: LessonState) => state.attempt !== null && state.attempt.outcome === null;
/** A question waits for a move. */
export const isOpen = (state: LessonState) => asking(state) !== null && state.attempt === null;

export function addHint(state: LessonState): LessonState {
  const q = asking(state);
  if (!q || state.attempt || state[q].hints >= 2) return state;
  return { ...state, repeated: false, [q]: { ...state[q], hints: state[q].hints + 1 } };
}

function toPunish(state: LessonState, played: Shown, answer: Answer, tries: number): LessonState {
  return {
    ...state,
    phase: 'punish',
    nav: open(played.line, 2, state.nav.kept),
    reply: { ...state.reply, answer, tries },
    attempt: null,
    played,
  };
}

function toResult(state: LessonState, best: Shown, answer: Answer, found: 'best' | 'good' | 'shown', tries: number): LessonState {
  return {
    ...state,
    phase: 'result',
    nav: open(best.line, 1, state.nav.kept),
    better: { ...state.better, answer, tries },
    attempt: null,
    repeated: false,
    best,
    found,
    revisited: false,
  };
}

export function showMe(state: LessonState): LessonState {
  if (isChecking(state)) return state;
  if (state.phase === 'reply') return toPunish(state, state.played, 'shown', state.reply.tries);
  if (state.phase === 'better') return toResult(state, state.best, 'shown', 'shown', state.better.tries);
  return state;
}

export function toBetter(state: LessonState): LessonState {
  if (state.phase !== 'punish') return state;
  return { ...state, phase: 'better', nav: switchTo(state.nav, state.best.line, 0), attempt: null };
}

export const retry = (state: LessonState): LessonState =>
  state.attempt && state.attempt.outcome !== null ? { ...state, attempt: null } : state;

export const restart = (lesson: Lesson, state: LessonState): LessonState => {
  const next = startLesson(lesson);
  return { ...next, nav: { ...next.nav, kept: state.nav.kept } };
};

/** The baseline question 2 judges against. */
export function lessonBaseline(lesson: Lesson, searched: { score: Score; pv: string[] } | null): Baseline {
  const stored = lesson.moment.bestLine;
  if (!searched?.pv.length) return { score: lesson.moment.before, line: stored };
  return { score: searched.score, line: searched.pv, also: [stored[0]] };
}

/**
 * He answers the open question with a move. Returns the new state; when `isChecking` holds afterwards,
 * the engine has to look at the position after the move and `settle` finishes the job.
 */
export function answer(lesson: Lesson, state: LessonState, uci: string): LessonState {
  const q = asking(state);
  if (!q || state.attempt) return state;
  const from = q === 'reply' ? lesson.record.fen : lesson.fen;
  const [step] = playLine(from, [uci]);
  if (!step) return state;
  if (q === 'reply') {
    const tries = state.reply.tries + 1;
    if (uci === lesson.moment.refutationLine[0]) return toPunish(state, state.played, scoreAnswer(state.reply), tries);
    return { ...state, reply: { ...state.reply, tries }, attempt: { step, outcome: null } };
  }
  if (uci === lesson.record.uci) return { ...state, repeated: true };
  const tries = state.better.tries + 1;
  if (uci === lesson.moment.bestLine[0]) return toResult(state, state.best, scoreAnswer(state.better), 'best', tries);
  return { ...state, repeated: false, better: { ...state.better, tries }, attempt: { step, outcome: null } };
}

/** The engine's look at the position after a try. `after` is from Tido's side. */
export function settle(lesson: Lesson, state: LessonState, after: Score, replyLine: string[], base: Baseline): LessonState {
  const q = asking(state);
  if (!q || !state.attempt || state.attempt.outcome !== null) return state;
  const { step } = state.attempt;
  const { moment, fen, opponent } = lesson;
  const miss = (outcome: NonNullable<Try['outcome']>, verdict?: Verdict): LessonState => ({
    ...state,
    [q]: { ...state[q], misses: state[q].misses + 1 },
    attempt: { step, outcome, after, replyLine, verdict },
  });

  if (q === 'reply') {
    if (!acceptsReply(moment.after, after)) return miss(step.uci === lesson.actual?.uci ? 'actual' : 'weak');
    const diagnosis = diagnose({
      fen,
      move: lesson.record.uci,
      before: moment.before,
      after,
      drop: lossBetween(moment.before, after),
      bestLine: moment.bestLine,
      replyLine: [step.uci, ...replyLine],
      previous: lesson.previous,
      actualReply: lesson.actual?.uci,
      opponent,
    })!;
    const line = makeLine('played', fen, lesson.path, [lesson.record.uci, ...shownReplies(diagnosis).map((s) => s.uci)]);
    const outcome = diagnosis.kind === 'punished' ? playedOutcome(diagnosis, opponent) : moment.playedOutcome;
    return toPunish(state, { line, diagnosis, own: true, score: after, outcome }, scoreAnswer(state.reply), state.reply.tries);
  }

  const result = judgeTry(step.uci, lesson.record.uci, base, after);
  if (result === 'best' || result === 'good') {
    const steps = shownLine(fen, playLine(fen, [step.uci, ...replyLine]), after);
    const ucis = steps.map((s) => s.uci);
    const diagnosis = diagnose({
      fen,
      move: lesson.record.uci,
      before: after,
      after: moment.after,
      drop: lossBetween(after, moment.after),
      bestLine: [step.uci, ...replyLine],
      replyLine: moment.refutationLine,
      previous: lesson.previous,
      opponent,
    })!;
    const shown: Shown = {
      line: makeLine('better', fen, lesson.path, ucis),
      diagnosis,
      own: true,
      score: after,
      outcome: betterOutcome(diagnosis, opponent),
    };
    return toResult(state, shown, scoreAnswer(state.better), result, state.better.tries);
  }
  const verdict = verdictOn({ fen, move: step.uci, base, after, replyLine, user: lesson.user, opponent, previous: lesson.previous });
  return miss(result === 'repeat' ? 'fail' : result, verdict);
}

/** Gives up on checking a try, when the engine cannot answer. */
export function abandon(state: LessonState): LessonState {
  const q = asking(state);
  if (!q || !isChecking(state)) return state;
  return { ...state, [q]: { ...state[q], tries: state[q].tries - 1 }, attempt: null };
}

/** Explores a failed try with the engine's reply already played. */
export function seeLine(state: LessonState): LessonState {
  const { attempt } = state;
  if (state.phase !== 'better' || attempt?.outcome !== 'fail') return state;
  const reply = attempt.replyLine?.[0];
  const nav = explore(state.nav, reply ? [attempt.step.uci, reply] : [attempt.step.uci], ['user', 'engine']);
  return { ...state, nav, attempt: null };
}

/** After a failed try, or while exploring one, his own move can be looked at again. */
export const canReview = (state: LessonState) =>
  state.phase === 'better' && (state.nav.left !== null || state.attempt?.outcome === 'fail');

/** Presses one of the two moves at the foot of the card. */
export function choose(state: LessonState, which: 'played' | 'better'): LessonState {
  if (state.phase === 'result') {
    return { ...state, nav: switchTo(state.nav, which === 'played' ? state.played.line : state.best.line, 1) };
  }
  if (state.phase === 'punish') {
    return which === 'better' ? toBetter(state) : { ...state, nav: switchTo(state.nav, state.played.line, 1) };
  }
  if (state.phase === 'better' && which === 'played' && canReview(state)) {
    return { ...state, phase: 'punish', attempt: null, nav: switchTo(state.nav, state.played.line, 1) };
  }
  return state;
}

export const comeBack = (state: LessonState): LessonState => ({ ...state, nav: leave(state.nav) });

/** Marks a finished lesson as opened again. */
export const revisit = (state: LessonState): LessonState => (state.phase === 'result' ? { ...state, revisited: true } : state);

export function resultOf(lesson: Lesson, state: LessonState, at: number): LessonResult | null {
  if (state.phase !== 'result' || !state.better.answer) return null;
  return {
    ...(lesson.asksReply && state.reply.answer ? { reply: state.reply.answer } : {}),
    better: state.better.answer,
    tries: state.reply.tries + state.better.tries,
    hints: state.reply.hints + state.better.hints,
    at,
  };
}

/* ---------- Words for a try that was not accepted ---------- */

export interface TryWords {
  label: string;
  headline: string;
  body: string;
  more: string;
  caption: Caption;
}

export function tryWords(lesson: Lesson, state: LessonState): TryWords | null {
  const { attempt } = state;
  if (!attempt?.outcome || !attempt.after) return null;
  const { step, outcome, after, verdict } = attempt;
  const { opponent, moment } = lesson;
  const lead = numbered(moment.ply + (state.phase === 'reply' ? 1 : 0), step.san);
  switch (outcome) {
    case 'actual':
      return {
        label: 'Not the strongest',
        headline: `That is what ${opponent} played.`,
        body: `${opponent} had better. Look again.`,
        more: '',
        caption: caption(lead, `The move ${opponent} played in the game. You would be ${standingAfter(after)}.`),
      };
    case 'weak':
      return {
        label: 'Not the strongest',
        headline: `${step.san} lets you off.`,
        body: `After ${step.san} you would be ${standingAfter(after)}.`,
        more: 'Look for something stronger.',
        caption: caption(lead, `${opponent} has a stronger reply than this.`),
      };
    case 'close':
      return {
        label: 'Close',
        headline: `${step.san} is playable, but there is better.`,
        body: verdict?.reply ? `${opponent} would answer ${verdict.reply.san}. Look for a stronger move.` : 'Look for a stronger move.',
        more: '',
        caption: caption(lead, verdict?.caption ?? 'gives up a little.', '?!', 'slight'),
      };
    case 'mate-missed':
      return {
        label: 'Close',
        headline: 'That still wins, but there is a mate.',
        body: 'Look again.',
        more: '',
        caption: caption(lead, `keeps you ${standingAfter(after)}, but lets the mate slip.`),
      };
    case 'fail': {
      const words = verdict && verdict.grade !== 'inaccuracy' ? verdict.words : 'loses ground';
      return {
        label: 'Not this one',
        headline: `${step.san} ${words}.`,
        body: verdict?.detail ?? '',
        more: adviceFor(verdict),
        caption: caption(lead, verdict?.caption ?? 'loses ground.', '?', 'weak'),
      };
    }
    default: {
      const unknown: never = outcome;
      return unknown;
    }
  }
}

function adviceFor(verdict: Verdict | undefined): string {
  const d = verdict?.diagnosis;
  if (!d) return '';
  if (d.pattern === 'walked-into-mate') return 'Look for a move that keeps your king safe.';
  if (d.kind === 'punished') return 'Look for a move that leaves nothing to take.';
  if (d.kind === 'missed') return 'Look for a move that takes the chance on offer.';
  return 'Look for a move that does more.';
}

/** The caption on his own accepted move in the result. */
export function ownCaption(lesson: Lesson, state: LessonState): Caption {
  const lead = numbered(lesson.moment.ply, state.best.line.moves[0].san);
  const best = lesson.moment.bestSan;
  if (state.found === 'best') return caption(lead, `is the engine’s first choice. ${best} works too.`);
  return caption(lead, `works too. The engine’s first choice was ${best}.`);
}

/** A second sentence for the caption on the better move. */
export function betterExtra(lesson: Lesson): string {
  const d = lesson.diagnosis;
  const { captured, to } = d.played.move;
  if (captured && lesson.moment.kind === 'punished' && !d.best?.move.captured) {
    return `The ${named(captured, to)} was never free.`;
  }
  const reply = d.reply;
  if (reply && lesson.moment.kind === 'punished' && d.strength?.kind !== 'deny') {
    const [first] = lesson.better.moves;
    const threats = threatsAfter(first, lesson.better.moves.slice(1));
    if (threats.length && !d.strength?.caption.includes(threats[0].to)) {
      return threats[0].type ? `It also attacks ${threatWords(threats[0])}.` : `It threatens ${threatWords(threats[0])}.`;
    }
  }
  return '';
}

export const unknownChip = (ply: number) => `${moveLabel(ply)} ?`;
