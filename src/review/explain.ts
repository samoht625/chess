import type { Move, PieceSymbol, Square } from 'chess.js';
import { other, PIECE_NAME, piecesOf, playLine, START_FEN, type Step, VALUE } from '../lib/chess.ts';
import type { Color, Kind, Moment, MoveRecord, PatternId, Score, Tag } from '../lib/types.ts';
import { BEHIND } from './config.ts';
import { habitFor, PATTERNS } from './patterns.ts';
import { isEven, isMated, isMating, isWinning, mateIn, standing, winPercent } from './score.ts';
import { board, forkTargets, isCheck, list, named, pieceTargets, type Target, takenSquare, targetWords } from './threats.ts';

interface Input {
  color: Color;
  moves: MoveRecord[];
  ply: number;
  fen: string;
  before: Score;
  after: Score;
  /** Win-chance points lost. */
  drop: number;
  bestLine: string[];
  replyLine: string[];
  /** The opponent's name. */
  opponent?: string;
}

/** Any move, from the game or tried on the board, with what the engine makes of it. Scores are from the mover's side. */
export interface MoveInput {
  fen: string;
  move: string;
  before: Score;
  after: Score;
  drop: number;
  /** The engine's line instead of the move. May be empty when unknown. */
  bestLine: string[];
  /** The engine's line after the move. */
  replyLine: string[];
  /** The move that led to `fen`. */
  previous?: { san: string; uci: string };
  /** The reply actually played in the game. */
  actualReply?: string;
  opponent?: string;
  /** For moves tried on the board: also count an early capture when the trades after it run on. */
  lenient?: boolean;
  /** The pattern found when the full lines were known. Lines cut short for replay must tell the same story. */
  known?: PatternId;
}

const LONGEST_SHOWN_MATE = 4;
const LONGEST_SHOWN_SWING = 6;
const QUIET_PLIES = 3;
const SOMEONE = 'your opponent';

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

export const plyOf = (fen: string) => {
  const [, turn, , , , number] = fen.split(' ');
  return (Number(number || 1) - 1) * 2 + (turn === 'b' ? 1 : 0);
};

function balance(fen: string, color: Color): number {
  return piecesOf(fen).reduce((sum, piece) => sum + VALUE[piece.type] * (piece.color === color ? 1 : -1), 0);
}

/** Whether move `index` takes back on the square where the move before it captured. */
export const recaptures = (steps: Step[], index: number) =>
  Boolean(steps[index]?.move.captured && steps[index - 1]?.move.captured && steps[index].move.to === steps[index - 1].move.to);

export interface Swing {
  points: number;
  /** Plies until that material has changed hands for good. */
  plies: number;
}

/**
 * Material won or lost over a line, read once the captures have stopped. Looks further only when it starts quietly.
 * `lead` is the number of moves in front of the engine's own line.
 */
export function materialSwing(fen: string, steps: Step[], color: Color, lead: number): Swing {
  const base = balance(fen, color);
  const after = steps.map((step) => balance(step.fen, color) - base);
  const captures = (index: number) => Boolean(steps[index]?.move.captured);
  let points = 0;
  for (const horizon of [5, 7]) {
    let end = Math.min(steps.length, lead + horizon);
    while (captures(end)) end++;
    points = after[end - 1] ?? 0;
    if (Math.abs(points) >= 1) break;
  }
  const plies = after.findIndex((value, index) => value === points && !recaptures(steps, index + 1)) + 1;
  // Too slow to replay is too slow to blame on this one move.
  return plies > lead + LONGEST_SHOWN_SWING ? { points: 0, plies: 0 } : { points, plies };
}

/** The first settled loss after an early capture, for long lines whose trades run past the usual horizon. */
function earlyLoss(fen: string, steps: Step[], color: Color): Swing {
  const base = balance(fen, color);
  const after = steps.map((step) => balance(step.fen, color) - base);
  for (let i = 1; i < Math.min(steps.length, 5); i++) {
    if (after[i] > -1 || recaptures(steps, i + 1) || !steps[i].move.captured) continue;
    const rest = after.slice(i, i + 5);
    if (!rest.every((value, k) => value <= -1 || recaptures(steps, i + k + 1))) continue;
    // Read it where the trades have settled, a few moves on.
    let end = Math.min(steps.length, 7) - 1;
    while (end > i && recaptures(steps, end + 1)) end--;
    const points = Math.min(after[i], after[end]);
    return { points, plies: after.indexOf(points) + 1 };
  }
  return { points: 0, plies: 0 };
}

/** Cut an engine line where it has made its point, so the replay ends on what the words describe. */
export function trimLine(steps: Step[], mate: number | null, needed: number): Step[] {
  if (mate !== null && Math.abs(mate) <= LONGEST_SHOWN_MATE) return steps.slice(0, Math.ceil(Math.abs(mate)) * 2);
  let end = needed;
  while (recaptures(steps, end)) end++;
  return steps.slice(0, end);
}

export function materialWords(points: number): string {
  if (points >= 8) return 'a queen';
  if (points >= 4.5) return 'a rook';
  if (points >= 3) return 'a piece';
  if (points >= 2) return 'two pawns’ worth of material';
  return 'a pawn';
}

/** The same in fewer words, for captions and outcomes. */
export const brief = (words: string) => words.replace('two pawns’ worth of material', 'two pawns');

/** Material summed up, without naming a piece that was not taken. */
function briefWords(points: number): string {
  if (points >= 4.5) return 'a lot of material';
  return brief(materialWords(points));
}

function trades(steps: Step[], plies: number, winner: Color) {
  const shown = steps.slice(0, plies);
  const takes = shown.filter(({ move }) => move.captured);
  return {
    won: takes.filter(({ move }) => move.color === winner),
    paid: takes.filter(({ move }) => move.color !== winner),
    promotes: shown.some(({ move }) => move.promotion),
  };
}

/** Names the pieces when the trade is simple enough to see on the board, and adds it up when it is not. */
function tradeWords(steps: Step[], { points, plies }: Swing, winner: Color, article: 'a' | 'your', summed = materialWords): string {
  const { won, paid, promotes } = trades(steps, plies, winner);
  if (promotes || won.length !== 1 || paid.length > 1) {
    const words = summed(Math.abs(points));
    // Name the piece after all when one of that worth was taken.
    const same = won.some(({ move }) => `a ${PIECE_NAME[move.captured!]}’s worth` === words);
    return same && !promotes ? words.replace('’s worth', '') : words;
  }
  const prize = `${article} ${PIECE_NAME[won[0].move.captured!]}`;
  return paid.length ? `${prize} for a ${PIECE_NAME[paid[0].move.captured!]}` : prize;
}

/** A sum of several trades, said so that it does not name a piece nobody took. */
function worthWords(points: number): string {
  if (points >= 8) return 'a queen’s worth';
  if (points >= 4.5) return 'a rook’s worth';
  if (points >= 3) return 'a piece';
  return points >= 2 ? 'two pawns' : 'a pawn';
}

/** The one thing a trade comes down to: "a pawn", "the knight", "a piece". */
function thingLost(steps: Step[], swing: Swing, winner: Color, decisive: Step | undefined): string {
  const { won, paid, promotes } = trades(steps, swing.plies, winner);
  const points = Math.abs(swing.points);
  const simple = !promotes && won.length === 1 && paid.length <= 1;
  const piece = simple ? won[0].move.captured : decisive?.move.captured;
  if (piece && (simple || (!promotes && VALUE[piece] === points))) return piece === 'p' ? 'a pawn' : `the ${PIECE_NAME[piece]}`;
  if (piece && !promotes && VALUE[piece] >= 3 && Math.abs(VALUE[piece] - points) <= 1) return `the ${PIECE_NAME[piece]}`;
  const biggest = Math.max(0, ...won.map(({ move }) => VALUE[move.captured!]));
  if (!promotes && biggest === 9 && points >= 6) return 'the queen';
  return briefWords(points);
}

function loosensKing(move: Move, fen: string): boolean {
  if (move.piece !== 'p') return false;
  const king = piecesOf(fen).find((piece) => piece.type === 'k' && piece.color === move.color);
  if (!king || king.square[1] !== (move.color === 'w' ? '1' : '8')) return false;
  const kingFile = king.square.charCodeAt(0);
  return 'abcgh'.includes(king.square[0]) && Math.abs(move.from.charCodeAt(0) - kingFile) <= 1;
}

export const isCastle = (move: Move) => move.san.startsWith('O-O');

function develops(move: Move): boolean {
  return (move.piece === 'n' || move.piece === 'b') && move.from[1] === (move.color === 'w' ? '1' : '8');
}

const takesBack = (move: Move, previous: { san: string; uci: string } | undefined) =>
  Boolean(move.captured && previous?.san.includes('x') && previous.uci.slice(2, 4) === move.to);

export type StrengthKind =
  | 'mate'
  | 'recapture'
  | 'free'
  | 'fork'
  | 'force'
  | 'castle'
  | 'escape'
  | 'protect'
  | 'capture'
  | 'check'
  | 'attack'
  | 'deny'
  | 'develop'
  | 'centre'
  | 'king'
  | 'other';

export interface Strength {
  kind: StrengthKind;
  /** A verb phrase that follows the move. */
  phrase: string;
  /** The same as a sentence of its own, for a caption. */
  caption: string;
}

/** What the engine's move achieves. */
function strength(
  input: MoveInput,
  color: Color,
  best: Step,
  threatened: Square | null,
  gain: number,
  gainWords: string,
  reply: Step | undefined,
  trade: string,
): Strength {
  const { fen, before, previous } = input;
  const ply = plyOf(fen);
  const chess = board(fen);
  const enemy = other(color);
  const { move } = best;
  const piece = PIECE_NAME[move.piece];
  const say = (kind: StrengthKind, phrase: string, caption: string): Strength => ({ kind, phrase, caption });

  if (isMating(before)) {
    const count = mateIn(before);
    return count === 1
      ? say('mate', 'is checkmate on the spot', 'Checkmate on the spot.')
      : say('mate', `forces mate in ${count}`, `This forces mate in ${count}.`);
  }
  if (move.captured) {
    if (takesBack(move, previous)) return say('recapture', `takes back on ${move.to}`, `You take back on ${move.to}.`);
    if (gain >= VALUE[move.captured] - 0.5 && gain >= 1) {
      const prize = named(move.captured, move.to);
      return say('free', `wins the ${prize}`, `You win the ${prize}.`);
    }
  }
  const targets = forkTargets(best);
  if (targets.length > 1 && gain >= 1) {
    const words = targetWords(targets.slice(0, 2));
    return say('fork', `forks ${words}`, `One move, two threats: ${words}.`);
  }
  if (gain >= 1) return say('force', `wins ${gainWords} by force`, `This wins ${trade} by force.`);
  if (isCastle(move)) return say('castle', 'tucks the king away and brings the rook into play', 'King safe, rook in play.');
  if (threatened && move.from === threatened) {
    return say('escape', `moves the ${piece} out of danger`, `You move the ${piece} out of danger.`);
  }
  if (threatened && board(best.fen).attackers(threatened, color).includes(move.to)) {
    const guarded = chess.get(threatened);
    const what = guarded ? named(guarded.type, threatened) : `piece on ${threatened}`;
    return say('protect', `protects the ${what}`, `You protect the ${what}.`);
  }
  const attackers = chess.attackers(move.from, enemy);
  const cheaper = attackers.some((square) => VALUE[chess.get(square)!.type] < VALUE[move.piece]);
  if (move.piece !== 'p' && move.piece !== 'k' && attackers.length && (cheaper || !chess.attackers(move.from, color).length)) {
    return say('escape', `moves the attacked ${piece} to safety`, `You move the attacked ${piece} to safety.`);
  }
  if (move.captured) {
    const prize = named(move.captured, move.to);
    return say('capture', `takes the ${prize} at the right moment`, `You take the ${prize} at the right moment.`);
  }
  if (isCheck(move.san)) return say('check', 'gains time with check', 'You gain time with check.');
  if (targets.length) {
    const words = targetWords(targets.slice(0, 2));
    return say('attack', `attacks ${words}`, `You attack ${words}.`);
  }
  if (reply && !reply.move.captured && board(best.fen).attackers(reply.move.to, color).includes(move.to)) {
    const kept = `the ${PIECE_NAME[reply.move.piece]} out of ${reply.move.to}`;
    return say('deny', `keeps ${kept}`, `You keep ${kept}.`);
  }
  if (develops(move) && ply < 30) {
    return say('develop', `develops the ${piece} to an active square`, `You develop the ${piece} to an active square.`);
  }
  if (move.piece === 'p' && ['d4', 'e4', 'd5', 'e5'].includes(move.to) && ply < 30) {
    return say('centre', 'claims space in the centre', 'You claim space in the centre.');
  }
  if (move.piece === 'k' && piecesOf(fen).length <= 12) {
    return say('king', 'brings the king into the endgame', 'You bring the king into the endgame.');
  }
  return say('other', 'keeps your position in better shape', 'This keeps your position in better shape.');
}

export interface Capture {
  step: Step;
  /** Index in the replies. Zero is the reply itself. */
  index: number;
  type: PieceSymbol;
  square: Square;
}

/**
 * The capture that decides what a move costs. When the reply's first capture is taken back evenly
 * and the loss comes later, it is the first later capture that is not taken back.
 */
function decisiveCapture(replies: Step[], plies: number): Capture | null {
  const at = (index: number): Capture => {
    const { move } = replies[index];
    return { step: replies[index], index, type: move.captured!, square: takenSquare(move) };
  };
  const even = (index: number) =>
    recaptures(replies, index + 1) && VALUE[replies[index + 1].move.captured!] >= VALUE[replies[index].move.captured!];
  const first = replies[0];
  if (!first?.move.captured) return null;
  const end = Math.min(plies, replies.length);
  if (!even(0)) {
    // A pawn taken in passing, often with check, is not the point when a piece falls right after.
    if (first.move.captured === 'p') {
      for (let index = 2; index < Math.min(end, 5); index += 2) {
        const taken = replies[index].move.captured;
        if (taken && VALUE[taken] >= 3 && !even(index)) return at(index);
      }
    }
    return at(0);
  }
  for (let index = 2; index < end; index += 2) {
    if (replies[index].move.captured && !even(index)) return at(index);
  }
  return at(0);
}

interface Finding {
  pattern: PatternId;
  title: string;
  problem: string;
  happened: string;
  /** A few words after the move played, for the recap. */
  gist: string;
  targets?: Target[];
  capture?: Capture;
}

export interface Diagnosis extends Finding {
  kind: Kind;
  habit: string;
  color: Color;
  fen: string;
  before: Score;
  after: Score;
  played: Step;
  best: Step | undefined;
  bestSteps: Step[];
  replies: Step[];
  reply: Step | undefined;
  /** Material lost after the move, and material the best move would have won. */
  loss: number;
  gain: number;
  lost: Swing;
  won: Swing;
  /** "a knight for a pawn" */
  lossTrade: string;
  gainTrade: string;
  /** "the knight" */
  lossThing: string;
  strength: Strength | null;
  targets: Target[];
}

function classify(input: MoveInput, d: Omit<Diagnosis, keyof Finding | 'kind' | 'habit' | 'strength' | 'targets'>, words: { loss: string; gain: string }): Finding {
  const { fen, before, after, previous } = input;
  const { color, played, best, replies, reply, loss, gain, lost } = d;
  const opponent = input.opponent ?? SOMEONE;
  const Opponent = capital(opponent);
  const enemy = other(color);
  const ply = plyOf(fen);
  const endgame = piecesOf(fen).length <= 12;
  const mover = PIECE_NAME[played.move.piece];

  if (best && isMating(before) && !isMating(after)) {
    const count = mateIn(before);
    return {
      pattern: 'missed-mate',
      title: count === 1 ? 'Missed checkmate in one' : `Missed a mate in ${count}`,
      problem: `${played.san} let the king escape when the game could have ended here.`,
      happened: count === 1 ? `${best.san} was checkmate.` : `${best.san} forced mate in ${count}.`,
      gist: count === 1 ? 'missed checkmate' : `missed mate in ${count}`,
    };
  }
  if (isMated(after) && !isMated(before) && reply) {
    const count = mateIn(after);
    const found = reply.uci === input.actualReply;
    return {
      pattern: 'walked-into-mate',
      title: count === 1 ? 'Allowed mate in one' : 'Walked into a forced mate',
      problem:
        count === 1
          ? `${played.san} overlooks ${reply.san}, which ${found ? 'ended the game' : 'would have ended the game at once'}.`
          : `${played.san} allows ${reply.san}, which starts a forced mate in ${count}.`,
      happened: count === 1 ? `${reply.san} was checkmate.` : `${reply.san} started a forced mate.`,
      gist: count === 1 ? `allowed ${reply.san}` : `walked into mate after ${reply.san}`,
    };
  }

  if (loss >= 1 && loss >= gain && reply) {
    const trade = d.lossTrade;
    const capture = decisiveCapture(replies, lost.plies - 1);
    const square = reply.move.to;
    if (capture) {
      const { step: taker, type, square: at, index } = capture;
      const prize = PIECE_NAME[type];
      const where = named(type, at);
      const takerName = PIECE_NAME[taker.move.piece];
      const lead = index === 0 ? taker.san : `after ${reply.san}, ${taker.san}`;
      const start = board(fen);
      const stayed = index === 0 || !replies.slice(0, index).some(({ move }) => move.color === color && (move.from === at || move.to === at));

      if (index === 0 && at === played.move.to) {
        const defended = board(played.fen).attackers(at, color).length > 0;
        const from = `${takerName} on ${taker.move.from}`;
        const title = `Lost the ${prize} on ${at}`;
        if (played.move.captured) {
          return {
            pattern: 'took-defended',
            title,
            problem: `${played.san} takes a ${PIECE_NAME[played.move.captured]}, but ${taker.san} takes back and you end up ${materialWords(loss)} down.`,
            happened: `You took a ${PIECE_NAME[played.move.captured]}, and taking back cost you ${trade}.`,
            gist: `took a defended ${PIECE_NAME[played.move.captured]}`,
            capture,
          };
        }
        return {
          pattern: 'hung-piece',
          title,
          problem: `${played.san} puts the ${prize} where the ${from} can take it${defended ? ', and the trade is bad for you' : ' for free'}.`,
          happened: `The ${prize} could simply be taken on ${at}.`,
          gist: `left the ${prize} to be taken`,
          capture,
        };
      }

      if (stayed && at !== played.move.to) {
        const wasAttacked = start.attackers(at, enemy).length > 0;
        const guarded =
          start.attackers(at, color).includes(played.move.from) &&
          (index === 0 || !board(played.fen).attackers(at, color).includes(played.move.to));
        if (guarded) {
          return {
            pattern: 'removed-guard',
            title: `Left the ${prize} on ${at} unguarded`,
            problem: `Your ${mover} was guarding the ${where}. After ${played.san}, ${index === 0 ? taker.san : `${reply.san} and then ${taker.san}`} ${index === 0 ? 'wins' : 'win'} ${words.loss}.`,
            happened: `Your ${mover} was guarding the ${where}.`,
            gist: `left the ${where} unguarded`,
            capture,
          };
        }
        if (wasAttacked) {
          return {
            pattern: 'ignored-threat',
            title: `Ignored the threat to ${at}`,
            problem: `The ${where} was already under attack. ${played.san} does not deal with it, and ${lead} wins ${words.loss}.`,
            happened: `The ${where} was already under attack.`,
            gist: `ignored the threat to ${at}`,
            capture,
          };
        }
        if (index === 0 || board(played.fen).attackers(at, enemy).length > 0) {
          return {
            pattern: 'opened-line',
            title: `Opened the way to ${at}`,
            problem: `${played.san} lets the ${takerName} in: ${lead} takes the ${prize} and wins ${words.loss}.`,
            happened: `Your move opened the way to the ${where}.`,
            gist: `opened the way to ${at}`,
            capture,
          };
        }
      }
    } else {
      const targets = forkTargets(reply);
      if (targets.length > 1) {
        const shown = targets.slice(0, 2);
        return {
          pattern: 'fork',
          title: `Allowed a fork on ${square}`,
          problem: `${played.san} allows ${reply.san}, which hits ${targetWords(shown, 'your')} at once and wins ${words.loss}.`,
          happened: `One move attacked two things: ${targetWords(shown)}.`,
          gist: `let the ${PIECE_NAME[reply.move.piece]} into ${square}`,
          targets: shown,
        };
      }
    }
    return {
      pattern: 'missed-their-tactic',
      title: `Lost ${words.loss}${words.loss.includes(' for ') ? '' : ' by force'}`,
      problem: `${played.san} allows ${reply.san}, and the moves that follow cost you ${words.loss}.`,
      happened: `${reply.san} started a sequence that won ${trade}.`,
      gist: `let ${reply.san} win ${d.lossThing}`,
      capture: capture ?? undefined,
    };
  }

  if (best && gain >= 1) {
    const target = best.move.captured;
    if (target && takesBack(best.move, previous)) {
      return {
        pattern: 'no-recapture',
        title: `Missed the recapture on ${best.move.to}`,
        problem: `Your opponent had just captured on ${best.move.to}. ${played.san} leaves that piece there.`,
        happened: `${Opponent} had just taken on ${best.move.to}, and you could take back.`,
        gist: `did not take back on ${best.move.to}`,
      };
    }
    if (target && gain >= VALUE[target] - 0.5) {
      return {
        pattern: 'missed-free-piece',
        title: `Missed a free ${PIECE_NAME[target]}`,
        problem: `The ${named(target, best.move.to)} was there to be taken, and ${played.san} walks past it.`,
        happened: `The ${named(target, best.move.to)} was there to be taken.`,
        gist: `passed up the ${named(target, best.move.to)}`,
      };
    }
    const targets = forkTargets(best);
    if (targets.length > 1) {
      const shown = targets.slice(0, 2);
      return {
        pattern: 'missed-fork',
        title: `Missed a ${PIECE_NAME[best.move.piece]} fork`,
        problem: `${played.san} passes up a double attack that was already on the board.`,
        happened: `${best.san} attacked two things: ${targetWords(shown)}.`,
        gist: `missed the fork ${best.san}`,
        targets: shown,
      };
    }
    return {
      pattern: 'missed-tactic',
      title: `Missed a way to win ${words.gain}`,
      problem: `${played.san} passes up a forcing sequence.`,
      happened: `${best.san} won ${d.gainTrade} by force.`,
      gist: `missed ${best.san}, which won ${d.gainTrade}`,
    };
  }

  if (best && isCastle(best.move)) {
    return {
      pattern: 'king-in-middle',
      title: 'Delayed castling',
      problem: `${played.san} leaves your king in the middle while lines are opening.`,
      happened: 'Your king stayed in the centre while lines were opening.',
      gist: 'left the king in the centre',
    };
  }
  if (loosensKing(played.move, fen)) {
    return {
      pattern: 'king-cover',
      title: 'Weakened your king’s cover',
      problem: `${played.san} moves a pawn that was sheltering your king.`,
      happened: `${played.san} moved a pawn that sheltered your king.`,
      gist: 'weakened the king’s cover',
    };
  }
  if (best && ply < 24 && develops(best.move) && !develops(played.move)) {
    const idle = named(best.move.piece, best.move.from);
    return {
      pattern: 'behind-in-development',
      title: 'Fell behind in development',
      problem: `${played.san} spends a move while your ${idle} still has not moved.`,
      happened: `Your ${idle} had still not moved.`,
      gist: `left the ${idle} at home`,
    };
  }
  if (best && played.move.captured && !best.move.captured) {
    return {
      pattern: 'traded-soon',
      title: `Traded on ${played.move.to} too soon`,
      problem: `${played.san} releases the tension and hands your opponent the easier game.`,
      happened: `Taking on ${played.move.to} helped ${opponent} more than you.`,
      gist: `helped ${opponent} more than you`,
    };
  }
  if (reply?.san.includes('+')) {
    return {
      pattern: 'allowed-check',
      title: 'Gave your opponent a useful check',
      problem: `${played.san} allows ${reply.san}, which drives your king and takes over the initiative.`,
      happened: `${reply.san} came with check and took over.`,
      gist: `allowed the check ${reply.san}`,
    };
  }
  const hit = reply ? pieceTargets(reply).slice(0, 2) : [];
  if (reply && hit.length && (input.known ? input.known === 'piece-chased' : input.drop >= 5)) {
    const what = list(hit.map(({ type, square }) => named(type, square)));
    return {
      pattern: 'piece-chased',
      title: `Ran into ${reply.san}`,
      problem: `${played.san} allows ${reply.san}, which attacks your ${what} and gains time.`,
      happened: `${reply.san} hit your ${what} and gained time.`,
      gist: `ran into ${reply.san}`,
      targets: hit.map(({ square, type }) => ({ square, type })),
    };
  }
  const shared = {
    problem: reply ? `${played.san} lets your opponent improve with ${reply.san}.` : `${played.san} gives away part of your advantage.`,
    gist: reply ? `let ${opponent} improve with ${reply.san}` : 'gave ground away',
  };
  if (ply < 24) {
    return {
      ...shared,
      pattern: 'lost-ground',
      title: 'Lost ground in the opening',
      happened: reply ? `${reply.san} gave ${opponent} the easier game.` : `${played.san} gave ${opponent} the easier game.`,
    };
  }
  return {
    ...shared,
    pattern: endgame ? 'endgame-slip' : 'drift',
    title: endgame ? 'Slipped in the endgame' : 'Let the position drift',
    happened: reply ? `${reply.san} improved ${opponent}’s position for free.` : `${played.san} gave away part of your advantage.`,
  };
}

/** What is wrong with any move, read from the engine's line after it and the line instead of it. */
export function diagnose(input: MoveInput): Diagnosis | null {
  const { fen, before, after } = input;
  const bestSteps = playLine(fen, input.bestLine);
  const [played, ...replies] = playLine(fen, [input.move, ...input.replyLine]);
  if (!played) return null;
  const color = played.move.color;
  const best: Step | undefined = bestSteps[0];
  const reply: Step | undefined = replies[0];
  const line = [played, ...replies];
  let lost = materialSwing(fen, line, color, 1);
  if (input.lenient && lost.points === 0) lost = earlyLoss(fen, line, color);
  const won = materialSwing(fen, bestSteps, color, 0);
  let loss = -lost.points;
  let gain = won.points;
  const known = input.known && PATTERNS[input.known].kind;
  if (known === 'quiet') [loss, gain] = [Math.min(loss, 0), Math.min(gain, 0)];
  if (known === 'missed') loss = Math.min(loss, 0);
  if (known === 'punished') gain = Math.min(gain, 0);
  const words = { loss: tradeWords(line, lost, other(color), 'your'), gain: tradeWords(bestSteps, won, color, 'a') };
  const decisive = loss >= 1 ? (decisiveCapture(replies, lost.plies - 1) ?? undefined) : undefined;
  const core = {
    color,
    fen,
    before,
    after,
    played,
    best,
    bestSteps,
    replies,
    reply,
    loss,
    gain,
    lost,
    won,
    lossTrade: tradeWords(line, lost, other(color), 'a', worthWords),
    gainTrade: tradeWords(bestSteps, won, color, 'a', worthWords),
    lossThing: thingLost(line, lost, other(color), decisive?.step ?? lastTaken(line, lost.plies, other(color))),
  };
  const finding = classify(input, core, words);
  if (input.known && finding.pattern !== input.known) {
    const forker = input.known === 'fork' ? reply : input.known === 'missed-fork' ? best : undefined;
    finding.pattern = input.known;
    finding.targets = forker ? forkTargets(forker).slice(0, 2) : [];
    if (known !== 'punished') finding.capture = undefined;
  }
  const capture = finding.capture ?? decisive;
  const threatened = loss >= 1 && capture && capture.square !== played.move.to ? capture.square : null;
  return {
    ...core,
    ...finding,
    capture,
    targets: finding.targets ?? [],
    kind: PATTERNS[finding.pattern].kind,
    habit: habitFor(finding.pattern, reply ? PIECE_NAME[reply.move.piece] : undefined),
    strength: best ? strength(input, color, best, threatened, gain, words.gain, reply, core.gainTrade) : null,
  };
}

/** The most valuable capture `winner` makes in the first `plies` moves. */
function lastTaken(steps: Step[], plies: number, winner: Color): Step | undefined {
  return steps
    .slice(0, plies)
    .filter(({ move }) => move.captured && move.color === winner)
    .sort((a, b) => VALUE[b.move.captured!] - VALUE[a.move.captured!])[0];
}

/** Material the side to move in `fen` loses over a line that starts with its own move. */
export function lossOver(fen: string, steps: Step[]): { points: number; thing: string; piece: PieceSymbol | null } {
  if (!steps.length) return { points: 0, thing: '', piece: null };
  const color = steps[0].move.color;
  const swing = materialSwing(fen, steps, color, 0);
  if (swing.points > -1) return { points: 0, thing: '', piece: null };
  const decisive = decisiveCapture(steps.slice(1), swing.plies - 1)?.step ?? lastTaken(steps, swing.plies, other(color));
  return { points: -swing.points, thing: thingLost(steps, swing, other(color), decisive), piece: decisive?.move.captured ?? null };
}

function tagFor({ before, after, drop }: Input): Tag {
  if ((isMating(before) && !isMating(after)) || (before.cp >= 300 && !isWinning(after) && drop >= 10)) return 'Missed Win';
  if (drop >= 15) return 'Blunder';
  if (drop >= 8) return 'Mistake';
  return 'Inaccuracy';
}

/** The replay goes on to the opponent's answer, so the words have to name it too. */
function withReply(problem: string, reply: Step | undefined, loss: number): string {
  if (!reply || problem.includes(reply.san)) return problem;
  const { captured } = reply.move;
  return captured && loss >= 1
    ? `${problem} Worse, ${reply.san} takes your ${PIECE_NAME[captured]}.`
    : `${problem} Your opponent’s best answer is ${reply.san}.`;
}

/** Where the move played leads. */
export function playedOutcome(d: Diagnosis, opponent: string): string {
  if (isMated(d.after)) return mateIn(d.after) === 1 ? 'Checkmate' : `Mated in ${mateIn(d.after)}`;
  if (d.loss >= 1) return `Down ${brief(d.lossTrade)}`;
  if (isMating(d.before) && !isMating(d.after)) return 'The mate is gone';
  if (isWinning(d.before) && !isWinning(d.after)) return 'The win is gone';
  return standing(d.after, opponent);
}

/** Where the better move leads. */
export function betterOutcome(d: Diagnosis, opponent: string): string {
  if (isMating(d.before)) return mateIn(d.before) === 1 ? 'Checkmate' : `Mate in ${mateIn(d.before)}`;
  if (d.gain >= 1) return `Wins ${brief(d.gainTrade)}`;
  if (isEven(d.before)) return 'Even game';
  if (winPercent(d.before) < BEHIND) return 'Still behind, but less';
  return standing(d.before, opponent);
}

/** The replies worth replaying after a move. */
export const shownReplies = (d: Diagnosis) =>
  trimLine(d.replies, d.after.mate, d.loss >= 1 ? Math.max(1, d.lost.plies - 1) : QUIET_PLIES);

/** The part of a good line worth replaying. `steps` starts with the good move. */
export function shownLine(fen: string, steps: Step[], score: Score): Step[] {
  if (!steps.length) return [];
  const won = materialSwing(fen, steps, steps[0].move.color, 0);
  return trimLine(steps, score.mate, Math.max(QUIET_PLIES, won.points >= 1 ? won.plies : 0));
}

export function explain(input: Input): Moment {
  const { moves, ply, before, after } = input;
  const opponent = input.opponent ?? 'Your opponent';
  const d = diagnose({
    fen: input.fen || START_FEN,
    move: moves[ply].uci,
    before,
    after,
    drop: input.drop,
    bestLine: input.bestLine,
    replyLine: input.replyLine,
    previous: moves[ply - 1],
    actualReply: moves[ply + 1]?.uci,
    opponent: input.opponent,
  })!;
  const best = d.best!;
  const improvement = trimLine(d.bestSteps, before.mate, Math.max(QUIET_PLIES, d.gain >= 1 ? d.won.plies : 0));
  return {
    ply,
    tag: tagFor(input),
    title: d.title,
    problem: withReply(d.problem, d.reply, d.loss),
    solution: `${best.san} ${d.strength!.phrase}.`,
    lesson: d.habit,
    bestSan: best.san,
    before,
    after,
    bestLine: improvement.map((step) => step.uci),
    refutationLine: shownReplies(d).map((step) => step.uci),
    kind: d.kind,
    pattern: d.pattern,
    happened: d.happened,
    playedOutcome: playedOutcome(d, opponent),
    betterOutcome: betterOutcome(d, opponent),
  };
}
