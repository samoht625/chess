import { other, PIECE_NAME, playLine, type Step, turnOf, VALUE } from '../lib/chess.ts';
import type { Color, Score } from '../lib/types.ts';
import { ACCEPT_LOSS, BEST_LOSS, BLUNDER_LOSS, REPLY_SLACK, WEAK_LOSS } from './config.ts';
import { brief, type Diagnosis, diagnose, lossOver, materialWords, recaptures } from './explain.ts';
import { endOf, isMated, isMating, isWinning, lossBetween, mateIn, winPercent } from './score.ts';
import { board, isCheck, named, targetWords } from './threats.ts';

export type Grade = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

/** What is known about the position a move was played from. Scores are from the mover's side. */
export interface Baseline {
  score: Score;
  /** The best line from there, when known. */
  line: string[];
  /** Other first moves that also count as best, such as a stored answer. */
  also?: string[];
}

export interface Judgement {
  grade: Grade;
  loss: number;
}

export function gradeFor(loss: number): Grade {
  if (loss < BEST_LOSS) return 'best';
  if (loss <= ACCEPT_LOSS) return 'good';
  if (loss <= WEAK_LOSS) return 'inaccuracy';
  if (loss <= BLUNDER_LOSS) return 'mistake';
  return 'blunder';
}

export const isFirstChoice = (move: string, base: Baseline) => base.line[0] === move || Boolean(base.also?.includes(move));

/** Judges a move against the best move in the position it was played from. Both scores from the mover's side. */
export function judge(move: string, base: Baseline, after: Score): Judgement {
  if (isFirstChoice(move, base)) return { grade: 'best', loss: 0 };
  const loss = lossBetween(base.score, after);
  if (isMated(after) && !isMated(base.score)) return { grade: 'blunder', loss };
  return { grade: gradeFor(loss), loss };
}

export const GRADE_MARK: Record<Grade, string> = { best: '✓', good: '✓', inaccuracy: '?!', mistake: '?', blunder: '??' };

export const isSound = (grade: Grade) => grade === 'best' || grade === 'good';

/* ---------- Answers in a lesson ---------- */

export type TryResult = 'best' | 'good' | 'repeat' | 'close' | 'mate-missed' | 'fail';

/** How question 2 takes a try. */
export function judgeTry(move: string, played: string, base: Baseline, after: Score): TryResult {
  if (move === played) return 'repeat';
  if (isFirstChoice(move, base)) return 'best';
  const loss = lossBetween(base.score, after);
  if (isMating(base.score) && !isMating(after) && (isWinning(after) || loss <= WEAK_LOSS)) return 'mate-missed';
  if (loss <= ACCEPT_LOSS) return 'good';
  if (loss <= WEAK_LOSS) return 'close';
  return 'fail';
}

/** Whether question 1 takes another reply. Both scores from Tido's side. */
export const acceptsReply = (expected: Score, after: Score) => winPercent(after) - winPercent(expected) <= REPLY_SLACK;

/** Moves of a search within `ACCEPT_LOSS` of its best, best first. Scores from the mover's side. */
export function goodMoves<T extends { score: Score }>(lines: T[]): T[] {
  const [top] = lines;
  if (!top) return [];
  return lines.filter(({ score }) => lossBetween(top.score, score) <= ACCEPT_LOSS && (!isMating(top.score) || isMating(score)));
}

/* ---------- Words ---------- */

export interface Verdict extends Judgement {
  /** A few words after the move: "loses the knight". */
  words: string;
  /** The sentence after the move in the caption. `**` marks bold. */
  caption: string;
  /** One more sentence for the card, never the caption's. */
  detail: string;
  /** The reply the engine gives. */
  reply: Step | undefined;
  diagnosis: Diagnosis | null;
}

export interface VerdictInput {
  fen: string;
  move: string;
  /** From the mover's side. */
  base: Baseline;
  /** From the mover's side. */
  after: Score;
  replyLine: string[];
  user: Color;
  opponent: string;
  previous?: { san: string; uci: string };
}

const sanOf = (fen: string, uci: string | undefined) => (uci ? playLine(fen, [uci])[0]?.san : undefined);

/** The piece he loses, when one capture stands for it. */
function lostPiece(d: Diagnosis) {
  if (d.capture) return d.capture.type;
  const taken = d.replies.slice(0, d.lost.plies - 1).filter(({ move }) => move.captured && move.color !== d.color);
  return taken.length === 1 ? taken[0].move.captured! : null;
}

/** Whether the best move would have lost the same material. */
function unavoidable(d: Diagnosis): boolean {
  if (d.loss < 1 || !d.bestSteps.length || -d.gain < 1) return false;
  const anyway = lossOver(d.fen, d.bestSteps);
  if (anyway.points < 1) return false;
  if (anyway.points >= d.loss) return true;
  const piece = lostPiece(d);
  return d.loss - anyway.points <= 1 && ((piece !== null && piece === anyway.piece) || anyway.thing === d.lossThing);
}

/** What still happens after the reply, to follow its name. */
function stillHappens(d: Diagnosis): string {
  const reply = d.reply!;
  if (reply.move.captured) return reply.move.to === d.played.move.to ? 'takes it' : `takes the ${PIECE_NAME[reply.move.captured]}`;
  return `wins ${d.lossThing}`;
}

function shortReason(d: Diagnosis): string {
  const { move } = d.played;
  const piece = PIECE_NAME[move.piece];
  const attacked = board(d.fen).attackers(move.from, other(d.color)).length > 0;
  if (move.captured) return `You take the ${PIECE_NAME[move.captured]}`;
  if (isCheck(move.san)) return 'You give check';
  if (attacked && move.piece !== 'k') return `The ${piece} runs`;
  if (move.piece === 'k') return 'The king steps aside';
  return `The ${piece} moves`;
}

/** Why a move of his fails, following the move's name. */
export function failureCaption(d: Diagnosis, opponent: string, anyway = false): string {
  const { reply, played, before, after } = d;
  if (!reply) return endOf(played.fen) === 'stalemate' ? 'is stalemate.' : 'gives up a little.';
  const r = `**${reply.san}**`;
  if (isMated(after) && !isMated(before)) {
    const count = mateIn(after);
    return count === 1 ? `allows ${r}, which is checkmate.` : `allows ${r}, and mate follows in ${count}.`;
  }
  if (isMated(after) && isMated(before)) return `does not hold. ${r} leads to mate in ${mateIn(after)}.`;
  if (d.loss >= 1 && (anyway || d.loss >= d.gain)) {
    if (anyway) return `${shortReason(d)}, but ${r} ${stillHappens(d)}.`;
    const words = brief(d.lossTrade);
    const { capture } = d;
    const direct = capture?.index === 0 ? capture : null;
    if (direct && direct.square === played.move.to && !played.move.captured) {
      const free = board(played.fen).attackers(direct.square, d.color).length === 0;
      return `puts the ${PIECE_NAME[direct.type]} where ${r} takes it${free ? ' for free' : ''}.`;
    }
    // A fork says more about why the capture fails.
    if (played.move.captured && d.pattern !== 'fork') {
      const down = brief(materialWords(d.loss));
      return `takes a ${PIECE_NAME[played.move.captured]}, but after ${r} you are ${down} down.`;
    }
    if (capture && d.pattern === 'removed-guard') {
      const where = named(capture.type, capture.square);
      return direct
        ? `takes the guard away from the ${where}. ${r} wins it.`
        : `takes the guard away from the ${where}. After ${r}, ${capture.step.san} wins it.`;
    }
    if (capture && d.pattern === 'ignored-threat') {
      const where = named(capture.type, capture.square);
      return direct
        ? `leaves the ${where} under attack. ${r} takes it.`
        : `leaves the ${where} under attack. After ${r}, ${capture.step.san} takes it.`;
    }
    if (d.pattern === 'fork') return `allows ${r}, which hits ${targetWords(d.targets)} at once.`;
    if (direct) return `opens the way for ${r}, which takes the ${named(direct.type, direct.square)}.`;
    return `allows ${r}, and what follows costs you ${words}.`;
  }
  if (isMating(before) && !isMating(after) && d.best) return `lets the mate go. **${d.best.san}** was the way.`;
  if (d.gain >= 1 && d.best) return `passes up **${d.best.san}**, which wins ${brief(d.gainTrade)}.`;
  return `gives up a little. ${opponent}’s best answer is ${r}.`;
}

function failureDetail(d: Diagnosis, opponent: string, anyway: boolean): string {
  const { reply, played } = d;
  if (!reply) return 'The game ends here.';
  if (isMated(d.after) && !isMated(d.before)) {
    return mateIn(d.after) === 1 ? 'Your king has no way out after that.' : 'No defence holds once that move is played.';
  }
  if (anyway) return 'The best move here loses that too.';
  if (d.loss >= 1 && d.loss >= d.gain) {
    const { capture } = d;
    if (capture?.index === 0 && capture.square === played.move.to) {
      const taker = named(reply.move.piece, reply.move.from);
      const guards = board(played.fen).attackers(capture.square, d.color).length;
      if (!guards) return `The ${taker} covers ${capture.square}, and nothing of yours guards it.`;
      return recaptures(d.replies, 1)
        ? `The ${taker} takes on ${capture.square}, and the trade that follows goes against you.`
        : `The ${taker} takes on ${capture.square}, and taking back would cost you more.`;
    }
    if (capture && d.pattern === 'removed-guard') {
      return `Your ${PIECE_NAME[played.move.piece]} on ${played.move.from} was guarding ${capture.square}.`;
    }
    if (capture && d.pattern === 'ignored-threat') return `That threat was on the board before you moved.`;
    if (d.pattern === 'fork') return 'You can only deal with one of the two threats.';
    const later = d.replies.slice(0, Math.max(1, d.lost.plies - 1));
    const [prize] = later
      .filter(({ move }) => move.captured && move.color !== d.color)
      .sort((a, b) => VALUE[b.move.captured!] - VALUE[a.move.captured!]);
    if (prize && prize !== reply) return `Soon after, ${prize.san} takes the ${PIECE_NAME[prize.move.captured!]}.`;
    return `${opponent} comes out ahead in the trade.`;
  }
  if (d.kind === 'missed') return 'There was more to be had in this position.';
  if (isCheck(reply.san)) return `${opponent} takes over with check.`;
  if (d.pattern === 'piece-chased') return `${opponent} gains time by attacking ${targetWords(d.targets)}.`;
  if (isWinning(d.after)) return 'Nothing is lost at once, but your advantage shrinks.';
  return `Nothing is lost at once, but ${opponent} gets the easier game.`;
}

/** What is lost either way: the piece the reply takes at once, when that is most of it. */
function sharedLoss(d: Diagnosis): string {
  const taken = d.reply?.move.captured;
  if (taken && taken !== 'p' && !recaptures(d.replies, 1) && d.loss >= 2) return `the ${PIECE_NAME[taken]}`;
  return d.lossThing;
}

function failureWords(grade: Grade, d: Diagnosis, anyway: boolean): string {
  if (anyway) return `still loses ${sharedLoss(d)}`;
  if (grade === 'inaccuracy') return 'gives up a little';
  if (isMated(d.after) && !isMated(d.before)) return 'allows mate';
  if (d.loss >= 1 && d.loss >= d.gain) return `loses ${d.lossThing}`;
  if (isMating(d.before) && !isMating(d.after)) return 'misses mate';
  if (d.gain >= 1) return 'misses a chance';
  if (isWinning(d.before) && !isWinning(d.after)) return 'lets the win slip';
  return grade === 'blunder' ? 'gives away a lot' : 'loses ground';
}

/** The verdict on a move played while exploring or tried in a lesson, with its words. */
export function verdictOn(input: VerdictInput): Verdict {
  const { fen, move, base, replyLine, user, opponent } = input;
  const judgement = judge(move, base, input.after);
  const { grade, loss } = judgement;
  const mine = turnOf(fen) === user;
  const d = diagnose({
    fen,
    move,
    before: base.score,
    after: input.after,
    drop: loss,
    bestLine: base.line,
    replyLine,
    previous: input.previous,
    opponent,
    lenient: true,
  });
  const reply = d?.reply;
  const bestSan = sanOf(fen, base.line[0]);
  const mated = d ? endOf(d.played.fen) === 'checkmate' : false;
  const make = (words: string, caption: string, detail: string): Verdict => ({
    ...judgement,
    words,
    caption,
    detail,
    reply,
    diagnosis: d,
  });

  if (!mine) {
    if (grade === 'best') {
      return make(`best for ${opponent}`, mated ? `is checkmate.` : `is ${opponent}’s strongest move.`, reply ? `Your best answer is ${reply.san}.` : 'The game ends here.');
    }
    if (grade === 'good') {
      return make(
        `good for ${opponent}`,
        bestSan ? `works for ${opponent} too. The engine’s first choice was ${bestSan}.` : `works for ${opponent} too.`,
        reply ? `Your best answer is ${reply.san}.` : 'The game ends here.',
      );
    }
    const r = reply ? `**${reply.san}**` : '';
    let caption = reply ? `gives you a chance. Your best answer is ${r}.` : 'gives you a chance.';
    if (d && reply) {
      if (isMated(d.after) && !isMated(d.before)) {
        caption = mateIn(d.after) === 1 ? `lets you mate with ${r}.` : `lets you force mate in ${mateIn(d.after)} with ${r}.`;
      } else if (d.loss >= 1) {
        caption =
          d.capture?.index === 0
            ? `lets you off. ${r} takes the ${named(d.capture.type, d.capture.square)}.`
            : `lets you off. After ${r} you win ${brief(d.lossTrade)}.`;
      } else if (bestSan) {
        caption = `lets you off. ${bestSan} was stronger for ${opponent}.`;
      }
    }
    return make('lets you off', caption, reply ? `Your best answer is ${reply.san}.` : 'The game ends here.');
  }

  const next = reply ? `${opponent}’s best answer is ${reply.san}.` : 'The game ends here.';
  if (grade === 'best') {
    const first = !base.line[0] || isFirstChoice(move, base);
    const caption = mated ? 'is checkmate.' : first ? 'is the engine’s first choice.' : 'is as good as the engine’s first choice.';
    return make('best move', caption, next);
  }
  if (grade === 'good') {
    return make('good move', bestSan ? `works too. The engine’s first choice was ${bestSan}.` : 'works too.', next);
  }
  if (!d) return make('gives up a little', 'gives up a little.', next);
  const anyway = !(isMated(d.after) && !isMated(d.before)) && unavoidable(d);
  let caption = failureCaption(d, opponent, anyway);
  if (grade !== 'inaccuracy' && caption.startsWith('gives up a little')) caption = caption.replace('gives up a little', 'loses ground');
  return make(failureWords(grade, d, anyway), caption, failureDetail(d, opponent, anyway));
}
