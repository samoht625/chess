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

const list = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

export function formatScore({ cp, mate }: Score): string {
  if (mate !== null) return Math.abs(mate) < 1 ? '#' : `${mate < 0 ? '−' : ''}M${Math.abs(mate)}`;
  const pawns = Math.abs(cp / 100).toFixed(1);
  return `${pawns === '0.0' ? '' : cp > 0 ? '+' : '−'}${pawns}`;
}

function standing({ cp, mate }: Score): string {
  if (mate !== null) return mate > 0 ? 'a forced win' : 'a forced loss';
  if (cp >= 500) return 'completely winning';
  if (cp >= 200) return 'winning';
  if (cp >= 70) return 'better';
  if (cp > -70) return 'level';
  if (cp > -200) return 'worse';
  if (cp > -500) return 'losing';
  return 'lost';
}

function balance(fen: string, color: Color): number {
  return piecesOf(fen).reduce((sum, piece) => sum + VALUE[piece.type] * (piece.color === color ? 1 : -1), 0);
}

/** Material after a line, read once the captures have stopped. */
function settledBalance(fen: string, steps: Step[], color: Color, plies: number): number {
  let end = Math.min(steps.length, plies);
  while (end < steps.length && (steps[end].move.captured || steps[end - 1]?.move.captured)) end++;
  return balance(end ? steps[end - 1].fen : fen, color);
}

/** Material won or lost over a line. Looks further only when the first few moves are quiet. */
function materialChange(fen: string, steps: Step[], color: Color, base: number): number {
  const soon = settledBalance(fen, steps, color, 5) - base;
  return Math.abs(soon) >= 1 ? soon : settledBalance(fen, steps, color, 9) - base;
}

function materialWords(points: number): string {
  if (points >= 8) return 'a queen';
  if (points >= 4.5) return 'a rook';
  if (points >= 3) return 'a piece';
  if (points >= 2) return 'two pawns’ worth of material';
  return 'a pawn';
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

function describeLine(steps: Step[], count: number): string {
  return steps
    .slice(0, count)
    .map((step) => step.san)
    .join(' ');
}

/** What the engine's move achieves, as a verb phrase that follows the move. */
function strength(
  input: Input,
  best: Step,
  steps: Step[],
  threatened: Square | null,
  gain: number,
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
    if (recapture) return `takes back on ${move.to} and keeps the material count even or better`;
    if (gain >= VALUE[move.captured] - 0.5 && gain >= 1) return `simply wins the ${named(move.captured, move.to)}`;
  }
  const targets = forkTargets(best);
  if (targets.length > 1 && gain >= 1) return `forks the ${list(targets.slice(0, 3))}`;
  if (gain >= 1) return `wins ${materialWords(gain)} by force: ${describeLine(steps, 5)}`;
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
    return `covers ${reply.move.to}, which takes the sting out of ${reply.san}`;
  }
  if (develops(move) && ply < 30) return `develops the ${PIECE_NAME[move.piece]} to an active square`;
  if (move.piece === 'p' && ['d4', 'e4', 'd5', 'e5'].includes(move.to) && ply < 30) return 'claims space in the centre';
  if (move.piece === 'k' && piecesOf(fen).length <= 12) return 'brings the king into the endgame';
  return `was the strongest move, with ${describeLine(steps.slice(1), 2) || 'a steady position'} to follow`;
}

function diagnose(input: Input, played: Step, best: Step, replies: Step[], loss: number, gain: number): Finding {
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
      lesson: 'When the enemy king is short of squares, look at every check before anything else.',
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
          : `After ${played.san}, ${reply.san} starts a forced mate in ${count}.`,
      lesson: 'Before each move, check which checks your opponent will have next.',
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
          ? `${played.san} takes a ${PIECE_NAME[played.move.captured]}, but ${reply.san} takes back and you come out behind.`
          : `${played.san} puts the ${PIECE_NAME[target]} where the ${taker} can take it${defended ? ', and the trade is bad for you' : ' for free'}.`,
        lesson: 'Before you let go of a piece, count who attacks and who defends its new square.',
      };
    }
    if (target && VALUE[target] >= 1) {
      const wasAttacked = new Chess(fen).attackers(square, enemy).length > 0;
      const guarded = new Chess(fen).attackers(square, color).includes(played.move.from);
      if (guarded) {
        return {
          title: `Left the ${PIECE_NAME[target]} on ${square} unguarded`,
          problem: `Your ${PIECE_NAME[played.move.piece]} was guarding the ${named(target, square)}. After ${played.san}, ${reply.san} wins ${materialWords(loss)}.`,
          lesson: 'Before moving a piece, check what it is already protecting.',
        };
      }
      return {
        title: wasAttacked ? `Ignored the threat to ${square}` : `Opened the way to ${square}`,
        problem: wasAttacked
          ? `The ${named(target, square)} was already under attack. ${played.san} does not deal with it, and ${reply.san} wins ${materialWords(loss)}.`
          : `${played.san} lets the ${PIECE_NAME[reply.move.piece]} in: ${reply.san} takes the ${PIECE_NAME[target]} and wins ${materialWords(loss)}.`,
        lesson: 'After every opponent move, ask what it attacks before you plan your own.',
      };
    }
    const targets = forkTargets(reply);
    if (targets.length > 1) {
      return {
        title: `Allowed a fork on ${square}`,
        problem: `${played.san} allows ${reply.san}, which hits your ${list(targets.slice(0, 3))} at the same time and wins ${materialWords(loss)}.`,
        lesson: `Watch the squares where one enemy ${PIECE_NAME[reply.move.piece]} could hit two of your pieces.`,
      };
    }
    return {
      title: `Lost ${materialWords(loss)} by force`,
      problem: `After ${played.san}, the line ${describeLine(replies, 4)} costs you ${materialWords(loss)}.`,
      lesson: 'Follow each forcing line (checks, captures, threats) one move further than feels needed.',
    };
  }

  if (gain >= 1) {
    const target = best.move.captured;
    if (target && previous?.san.includes('x') && previous.uci.slice(2, 4) === best.move.to) {
      return {
        title: `Missed the recapture on ${best.move.to}`,
        problem: `Your opponent had just captured on ${best.move.to}. ${played.san} leaves that piece there.`,
        lesson: 'When something of yours is taken, look at the recapture first.',
      };
    }
    if (target && gain >= VALUE[target] - 0.5) {
      return {
        title: `Missed a free ${PIECE_NAME[target]}`,
        problem: `The ${named(target, best.move.to)} was there to be taken, and ${played.san} walks past it.`,
        lesson: 'Scan for undefended enemy pieces at the start of every turn.',
      };
    }
    if (forkTargets(best).length > 1) {
      return {
        title: `Missed a ${PIECE_NAME[best.move.piece]} fork`,
        problem: `${played.san} passes up a double attack that was already on the board.`,
        lesson: 'Loose pieces invite double attacks. Note which ones are undefended, then look for a move that hits two.',
      };
    }
    return {
      title: `Missed a way to win ${materialWords(gain)}`,
      problem: `${played.san} passes up a forcing sequence.`,
      lesson: 'Look at checks, captures and threats first, in that order, before quiet moves.',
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
      problem: `${played.san} moves a pawn that was sheltering your king, and pawns cannot go back.`,
      lesson: 'Leave the pawns in front of your king alone unless you have a concrete reason.',
    };
  }
  if (ply < 24 && develops(best.move) && !develops(played.move)) {
    return {
      title: 'Fell behind in development',
      problem: `${played.san} spends a move while your ${PIECE_NAME[best.move.piece]} on ${best.move.from} still has not moved.`,
      lesson: 'In the opening, bring out a new piece with each move unless there is a tactic.',
    };
  }
  if (played.move.captured && !best.move.captured) {
    return {
      title: `Traded on ${played.move.to} too soon`,
      problem: `${played.san} releases the tension and hands your opponent the easier game.`,
      lesson: 'You do not have to capture just because you can. Ask who gains from the trade.',
    };
  }
  if (reply?.san.includes('+')) {
    return {
      title: 'Gave your opponent a useful check',
      problem: `${played.san} allows ${reply.san}, which drives your king and takes over the initiative.`,
      lesson: 'Before each move, check which checks your opponent will have next.',
    };
  }
  const hit = reply ? forkTargets(reply) : [];
  if (reply && hit.length && input.drop >= 5) {
    return {
      title: `Ran into ${reply.san}`,
      problem: `${played.san} allows ${reply.san}, which attacks your ${list(hit.slice(0, 2))} and gains time. Play goes on ${describeLine(replies.slice(1), 3)}, with your opponent setting the pace.`,
      lesson: 'Before you settle on a square, check whether a pawn or minor piece can chase you off it.',
    };
  }
  return {
    title: ply < 24 ? 'Lost ground in the opening' : endgame ? 'Slipped in the endgame' : 'Let the position drift',
    problem: `${played.san} does little against your opponent’s plan${reply ? `: ${describeLine(replies, 3)}` : ''}.`,
    lesson: endgame
      ? 'In endgames, activate the king and push passed pawns before anything else.'
      : 'With no tactics on the board, find your least active piece and improve it.',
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

export function explain(input: Input): Moment {
  const { color, moves, ply, fen, before, after, drop } = input;
  const record = moves[ply];
  const start = fen || START_FEN;
  const bestSteps = playLine(start, input.bestLine);
  const [played] = playLine(start, [record.uci]);
  const replies = playLine(played.fen, input.replyLine);
  const best = bestSteps[0];
  const base = balance(start, color);
  const loss = -materialChange(played.fen, replies, color, base);
  const gain = materialChange(start, bestSteps, color, base);
  const finding = diagnose(input, played, best, replies, loss, gain);
  const captureTarget =
    loss >= 1 && replies[0]?.move.captured && replies[0].move.to !== played.move.to ? replies[0].move.to : null;

  const sentences = [finding.problem, `${best.san} ${strength(input, best, bestSteps, captureTarget, gain, replies[0])}.`];
  if (standing(before) !== standing(after)) {
    sentences.push(`You went from ${standing(before)} (${formatScore(before)}) to ${standing(after)} (${formatScore(after)}).`);
  }
  if (record.spent < 4000 && record.clock > 120_000 && drop >= 8) {
    const seconds = Math.max(1, Math.round(record.spent / 1000));
    sentences.push(
      `You took ${seconds} second${seconds === 1 ? '' : 's'} over it with ${Math.floor(record.clock / 60_000)} minutes left.`,
    );
  }

  return {
    ply,
    tag: tagFor(input),
    title: finding.title,
    body: sentences.join(' '),
    lesson: finding.lesson,
    bestSan: best.san,
    bestUci: best.uci,
    before,
    after,
    bestLine: bestSteps.map((step) => step.uci),
    refutation: replies[0]?.uci ?? null,
  };
}
