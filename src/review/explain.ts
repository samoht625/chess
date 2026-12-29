import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import { other, PIECE_NAME, piecesOf, playLine, START_FEN, type Step, VALUE } from '../lib/chess.ts';
import type { Color, Moment, MoveRecord, Score, Tag } from '../lib/types.ts';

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
}

interface Finding {
  title: string;
  problem: string;
  lesson: string;
}

const LONGEST_SHOWN_MATE = 4;
const LONGEST_SHOWN_SWING = 6;
const QUIET_PLIES = 3;

const list = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

export function formatScore({ cp, mate }: Score): string {
  if (mate !== null) return Math.abs(mate) < 1 ? '#' : `${mate < 0 ? '−' : ''}M${Math.abs(mate)}`;
  const pawns = Math.abs(cp / 100).toFixed(1);
  return `${pawns === '0.0' ? '' : cp > 0 ? '+' : '−'}${pawns}`;
}

function balance(fen: string, color: Color): number {
  return piecesOf(fen).reduce((sum, piece) => sum + VALUE[piece.type] * (piece.color === color ? 1 : -1), 0);
}

/** Whether move `index` takes back on the square where the move before it captured. */
const recaptures = (steps: Step[], index: number) =>
  Boolean(steps[index]?.move.captured && steps[index - 1]?.move.captured && steps[index].move.to === steps[index - 1].move.to);

interface Swing {
  points: number;
  /** Plies until that material has changed hands for good. */
  plies: number;
}

/**
 * Material won or lost over a line, read once the captures have stopped. Looks further only when it starts quietly.
 * `lead` is the number of moves in front of the engine's own line.
 */
function materialSwing(fen: string, steps: Step[], color: Color, lead: number): Swing {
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

/** Cut an engine line where it has made its point, so the replay ends on what the words describe. */
function trimLine(steps: Step[], mate: number | null, needed: number): Step[] {
  if (mate !== null && Math.abs(mate) <= LONGEST_SHOWN_MATE) return steps.slice(0, Math.ceil(Math.abs(mate)) * 2);
  let end = needed;
  while (recaptures(steps, end)) end++;
  return steps.slice(0, end);
}

function materialWords(points: number): string {
  if (points >= 8) return 'a queen';
  if (points >= 4.5) return 'a rook';
  if (points >= 3) return 'a piece';
  if (points >= 2) return 'two pawns’ worth of material';
  return 'a pawn';
}

/** Names the pieces when the trade is simple enough to see on the board, and adds it up when it is not. */
function tradeWords(steps: Step[], { points, plies }: Swing, winner: Color, article: 'a' | 'your'): string {
  const takes = steps.slice(0, plies).filter(({ move }) => move.captured);
  const won = takes.filter(({ move }) => move.color === winner);
  const paid = takes.filter(({ move }) => move.color !== winner);
  const promotes = steps.slice(0, plies).some(({ move }) => move.promotion);
  if (promotes || won.length !== 1 || paid.length > 1) return materialWords(Math.abs(points));
  const prize = `${article} ${PIECE_NAME[won[0].move.captured!]}`;
  return paid.length ? `${prize} for a ${PIECE_NAME[paid[0].move.captured!]}` : prize;
}

const named = (type: PieceSymbol, square: string) => `${PIECE_NAME[type]} on ${square}`;

/** Valuable or loose enemy pieces attacked by the piece that just moved. */
function forkTargets(step: Step): string[] {
  const chess = new Chess(step.fen);
  const attacker = step.move.color;
  const own = VALUE[step.move.promotion ?? step.move.piece];
  return piecesOf(step.fen)
    .filter(({ color, type, square }) => {
      if (color === attacker || !chess.attackers(square, attacker).includes(step.move.to)) return false;
      if (type === 'k' || VALUE[type] > own) return true;
      return type !== 'p' && chess.attackers(square, color).length === 0;
    })
    .sort((a, b) => (b.type === 'k' ? 99 : VALUE[b.type]) - (a.type === 'k' ? 99 : VALUE[a.type]))
    .map(({ type, square }) => named(type, square));
}

function loosensKing(move: Move, fen: string): boolean {
  if (move.piece !== 'p') return false;
  const king = piecesOf(fen).find((piece) => piece.type === 'k' && piece.color === move.color);
  if (!king || king.square[1] !== (move.color === 'w' ? '1' : '8')) return false;
  const kingFile = king.square.charCodeAt(0);
  return 'abcgh'.includes(king.square[0]) && Math.abs(move.from.charCodeAt(0) - kingFile) <= 1;
}

const isCastle = (move: Move) => move.san.startsWith('O-O');

function develops(move: Move): boolean {
  return (move.piece === 'n' || move.piece === 'b') && move.from[1] === (move.color === 'w' ? '1' : '8');
}

/** What the engine's move achieves, as a verb phrase that follows the move. */
function strength(
  input: Input,
  best: Step,
  threatened: Square | null,
  gain: number,
  gainWords: string,
  reply: Step | undefined,
): string {
  const { color, fen, before, moves, ply } = input;
  const chess = new Chess(fen);
  const enemy = other(color);
  const { move } = best;
  if (before.mate !== null && before.mate > 0) {
    return Math.ceil(before.mate) === 1 ? 'is checkmate on the spot' : `forces mate in ${before.mate}`;
  }
  const previous = moves[ply - 1];
  if (move.captured) {
    const recapture = previous?.san.includes('x') && previous.uci.slice(2, 4) === move.to;
    if (recapture) return `takes back on ${move.to}`;
    if (gain >= VALUE[move.captured] - 0.5 && gain >= 1) return `simply wins the ${named(move.captured, move.to)}`;
  }
  const targets = forkTargets(best);
  if (targets.length > 1 && gain >= 1) return `forks the ${list(targets.slice(0, 3))}`;
  if (gain >= 1) return `wins ${gainWords} by force`;
  if (isCastle(move)) return 'tucks the king away and brings the rook into play';
  if (threatened && move.from === threatened) return `moves the ${PIECE_NAME[move.piece]} out of danger`;
  if (threatened && new Chess(best.fen).attackers(threatened, color).includes(move.to)) {
    return `protects the piece on ${threatened}`;
  }
  const attackers = chess.attackers(move.from, enemy);
  const cheaper = attackers.some((square) => VALUE[chess.get(square)!.type] < VALUE[move.piece]);
  if (move.piece !== 'p' && move.piece !== 'k' && attackers.length && (cheaper || !chess.attackers(move.from, color).length)) {
    return `moves the attacked ${PIECE_NAME[move.piece]} to safety`;
  }
  if (move.captured) return `takes the ${named(move.captured, move.to)} at the right moment`;
  if (move.san.includes('+')) return 'gains time with check';
  if (targets.length) return `attacks the ${list(targets.slice(0, 2))}`;
  if (reply && !reply.move.captured && new Chess(best.fen).attackers(reply.move.to, color).includes(move.to)) {
    return `keeps the ${PIECE_NAME[reply.move.piece]} out of ${reply.move.to}`;
  }
  if (develops(move) && ply < 30) return `develops the ${PIECE_NAME[move.piece]} to an active square`;
  if (move.piece === 'p' && ['d4', 'e4', 'd5', 'e5'].includes(move.to) && ply < 30) return 'claims space in the centre';
  if (move.piece === 'k' && piecesOf(fen).length <= 12) return 'brings the king into the endgame';
  return 'keeps your position in better shape';
}

function diagnose(
  input: Input,
  played: Step,
  best: Step,
  replies: Step[],
  loss: number,
  gain: number,
  words: { loss: string; gain: string },
): Finding {
  const { color, fen, before, after, moves, ply } = input;
  const enemy = other(color);
  const reply = replies[0];
  const previous = moves[ply - 1];
  const hadMate = before.mate !== null && before.mate > 0;
  const hasMate = after.mate !== null && after.mate > 0;
  const endgame = piecesOf(fen).length <= 12;

  if (hadMate && !hasMate) {
    const count = Math.ceil(before.mate!);
    return {
      title: count === 1 ? 'Missed checkmate in one' : `Missed a mate in ${count}`,
      problem: `${played.san} let the king escape when the game could have ended here.`,
      lesson: 'When their king is short of squares, try every check first.',
    };
  }
  if (after.mate !== null && after.mate < 0 && !(before.mate !== null && before.mate < 0) && reply) {
    const count = Math.max(1, Math.abs(after.mate));
    const happened = reply.uci === moves[ply + 1]?.uci;
    return {
      title: count === 1 ? 'Allowed mate in one' : 'Walked into a forced mate',
      problem:
        count === 1
          ? `${played.san} overlooks ${reply.san}, which ${happened ? 'ended the game' : 'would have ended the game at once'}.`
          : `${played.san} allows ${reply.san}, which starts a forced mate in ${count}.`,
      lesson: 'Before you move, look for the checks it allows.',
    };
  }

  if (loss >= 1 && loss >= gain && reply) {
    const target = reply.move.captured;
    const square = reply.move.to;
    if (target && square === played.move.to) {
      const board = new Chess(played.fen);
      const defended = board.attackers(square, color).length > 0;
      const taker = `${PIECE_NAME[reply.move.piece]} on ${reply.move.from}`;
      return {
        title: `Lost the ${PIECE_NAME[target]} on ${square}`,
        problem: played.move.captured
          ? `${played.san} takes a ${PIECE_NAME[played.move.captured]}, but ${reply.san} takes back and you end up ${materialWords(loss)} down.`
          : `${played.san} puts the ${PIECE_NAME[target]} where the ${taker} can take it${defended ? ', and the trade is bad for you' : ' for free'}.`,
        lesson: 'Count attackers and defenders of a square before you use it.',
      };
    }
    if (target && VALUE[target] >= 1) {
      const wasAttacked = new Chess(fen).attackers(square, enemy).length > 0;
      const guarded = new Chess(fen).attackers(square, color).includes(played.move.from);
      if (guarded) {
        return {
          title: `Left the ${PIECE_NAME[target]} on ${square} unguarded`,
          problem: `Your ${PIECE_NAME[played.move.piece]} was guarding the ${named(target, square)}. After ${played.san}, ${reply.san} wins ${words.loss}.`,
          lesson: 'Before you move a piece, check what it protects.',
        };
      }
      return {
        title: wasAttacked ? `Ignored the threat to ${square}` : `Opened the way to ${square}`,
        problem: wasAttacked
          ? `The ${named(target, square)} was already under attack. ${played.san} does not deal with it, and ${reply.san} wins ${words.loss}.`
          : `${played.san} lets the ${PIECE_NAME[reply.move.piece]} in: ${reply.san} takes the ${PIECE_NAME[target]} and wins ${words.loss}.`,
        lesson: 'After each opponent move, first ask what it attacks.',
      };
    }
    const targets = forkTargets(reply);
    if (targets.length > 1) {
      return {
        title: `Allowed a fork on ${square}`,
        problem: `${played.san} allows ${reply.san}, which hits your ${list(targets.slice(0, 3))} at once and wins ${words.loss}.`,
        lesson: `Watch for squares where a ${PIECE_NAME[reply.move.piece]} could hit two of your pieces.`,
      };
    }
    return {
      title: `Lost ${words.loss}${words.loss.includes(' for ') ? '' : ' by force'}`,
      problem: `${played.san} allows ${reply.san}, and the moves that follow cost you ${words.loss}.`,
      lesson: 'Follow checks and captures one move further than feels needed.',
    };
  }

  if (gain >= 1) {
    const target = best.move.captured;
    if (target && previous?.san.includes('x') && previous.uci.slice(2, 4) === best.move.to) {
      return {
        title: `Missed the recapture on ${best.move.to}`,
        problem: `Your opponent had just captured on ${best.move.to}. ${played.san} leaves that piece there.`,
        lesson: 'When something is taken, look at the recapture first.',
      };
    }
    if (target && gain >= VALUE[target] - 0.5) {
      return {
        title: `Missed a free ${PIECE_NAME[target]}`,
        problem: `The ${named(target, best.move.to)} was there to be taken, and ${played.san} walks past it.`,
        lesson: 'Start every turn by scanning for undefended enemy pieces.',
      };
    }
    if (forkTargets(best).length > 1) {
      return {
        title: `Missed a ${PIECE_NAME[best.move.piece]} fork`,
        problem: `${played.san} passes up a double attack that was already on the board.`,
        lesson: 'Spot undefended pieces, then look for a move that hits two.',
      };
    }
    return {
      title: `Missed a way to win ${words.gain}`,
      problem: `${played.san} passes up a forcing sequence.`,
      lesson: 'Look at checks, captures and threats before quiet moves.',
    };
  }

  if (isCastle(best.move)) {
    return {
      title: 'Delayed castling',
      problem: `${played.san} leaves your king in the middle while lines are opening.`,
      lesson: 'If castling is available and nothing is hanging, it is rarely wrong.',
    };
  }
  if (loosensKing(played.move, fen)) {
    return {
      title: 'Weakened your king’s cover',
      problem: `${played.san} moves a pawn that was sheltering your king.`,
      lesson: 'Leave the pawns in front of your king where they are.',
    };
  }
  if (ply < 24 && develops(best.move) && !develops(played.move)) {
    return {
      title: 'Fell behind in development',
      problem: `${played.san} spends a move while your ${PIECE_NAME[best.move.piece]} on ${best.move.from} still has not moved.`,
      lesson: 'In the opening, bring out a new piece with each move.',
    };
  }
  if (played.move.captured && !best.move.captured) {
    return {
      title: `Traded on ${played.move.to} too soon`,
      problem: `${played.san} releases the tension and hands your opponent the easier game.`,
      lesson: 'Before you capture, ask who gains from the trade.',
    };
  }
  if (reply?.san.includes('+')) {
    return {
      title: 'Gave your opponent a useful check',
      problem: `${played.san} allows ${reply.san}, which drives your king and takes over the initiative.`,
      lesson: 'Before you move, look for the checks it allows.',
    };
  }
  const hit = reply ? forkTargets(reply) : [];
  if (reply && hit.length && input.drop >= 5) {
    return {
      title: `Ran into ${reply.san}`,
      problem: `${played.san} allows ${reply.san}, which attacks your ${list(hit.slice(0, 2))} and gains time.`,
      lesson: 'Before you pick a square, check what can chase you off it.',
    };
  }
  return {
    title: ply < 24 ? 'Lost ground in the opening' : endgame ? 'Slipped in the endgame' : 'Let the position drift',
    problem: reply
      ? `${played.san} lets your opponent improve with ${reply.san}.`
      : `${played.san} gives away part of your advantage.`,
    lesson: endgame
      ? 'In endgames, activate the king and push passed pawns.'
      : 'With no tactics around, improve your least active piece.',
  };
}

function tagFor({ before, after, drop }: Input): Tag {
  const hadMate = before.mate !== null && before.mate > 0;
  const stillWinning = after.mate !== null ? after.mate > 0 : after.cp >= 300;
  if ((hadMate && !(after.mate !== null && after.mate > 0)) || (before.cp >= 300 && !stillWinning && drop >= 10))
    return 'Missed Win';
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

export function explain(input: Input): Moment {
  const { color, moves, ply, fen, before, after } = input;
  const start = fen || START_FEN;
  const bestSteps = playLine(start, input.bestLine);
  const [played, ...replies] = playLine(start, [moves[ply].uci, ...input.replyLine]);
  const best = bestSteps[0];
  const lost = materialSwing(start, [played, ...replies], color, 1);
  const won = materialSwing(start, bestSteps, color, 0);
  const loss = -lost.points;
  const gain = won.points;
  const words = {
    loss: tradeWords([played, ...replies], lost, other(color), 'your'),
    gain: tradeWords(bestSteps, won, color, 'a'),
  };
  const finding = diagnose(input, played, best, replies, loss, gain, words);
  const captureTarget =
    loss >= 1 && replies[0]?.move.captured && replies[0].move.to !== played.move.to ? replies[0].move.to : null;

  const refutation = trimLine(replies, after.mate, loss >= 1 ? Math.max(1, lost.plies - 1) : QUIET_PLIES);
  const improvement = trimLine(bestSteps, before.mate, Math.max(QUIET_PLIES, gain >= 1 ? won.plies : 0));
  return {
    ply,
    tag: tagFor(input),
    title: finding.title,
    problem: withReply(finding.problem, replies[0], loss),
    solution: `${best.san} ${strength(input, best, captureTarget, gain, words.gain, replies[0])}.`,
    lesson: finding.lesson,
    bestSan: best.san,
    before,
    after,
    bestLine: improvement.map((step) => step.uci),
    refutationLine: refutation.map((step) => step.uci),
  };
}
