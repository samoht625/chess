import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import { other, parseUci, piecesOf, toUci, VALUE } from '../lib/chess.ts';
import type { Color } from '../lib/types.ts';

/** What the opponent can see on the board before it calculates. */
export interface Position {
  board: Chess;
  color: Color;
  /** Full moves played so far, counting from one. */
  moveNumber: number;
  legal: Map<string, Move>;
  last: Move | null;
  lastOwn: Move | null;
  /** Where each of the mover's pieces started and how often it has moved. */
  trail: Map<Square, { home: Square; moves: number }>;
  canCastle: boolean;
  undeveloped: number;
  /** The mover's pieces that stand to be lost, with the material at stake. */
  hanging: Map<Square, number>;
  history: Move[];
  /** How often each position has occurred so far. */
  seen: Map<string, number>;
}

export const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

export interface Traits {
  /** Material won by a capture after the exchange on that square. */
  gain: number;
  /** Material the moved piece risks on its new square. */
  risk: number;
  /** Material this move gives away at once, net of anything captured. */
  donated: number;
  check: boolean;
  /** How much the move threatens an enemy piece. */
  threat: number;
  /** Opening-principle preference in centipawns. */
  bias: number;
  aimless: boolean;
}

const order = (type: PieceSymbol) => (type === 'k' ? 100 : VALUE[type]);
const file = (square: Square) => square.charCodeAt(0) - 97;
const rank = (square: Square, color: Color) => (color === 'w' ? Number(square[1]) : 9 - Number(square[1]));
const isCastle = (move: Move) => move.isKingsideCastle() || move.isQueensideCastle();

/** Material `by` can win by capturing on `square`. */
export function exchange(board: Chess, square: Square, by: Color, depth = 0): number {
  const victim = board.get(square);
  if (!victim || victim.color === by) return 0;
  let from: Square | null = null;
  let type: PieceSymbol = 'k';
  for (const attacker of board.attackers(square, by)) {
    const piece = board.get(attacker)!.type;
    if (!from || order(piece) < order(type)) [from, type] = [attacker, piece];
  }
  if (!from) return 0;
  const gain = VALUE[victim.type];
  if (depth > 5) return gain;
  board.remove(from);
  board.remove(square);
  board.put({ type, color: by }, square);
  const reply = type === 'k' ? (board.isAttacked(square, other(by)) ? Infinity : 0) : exchange(board, square, other(by), depth + 1);
  board.remove(square);
  board.put(victim, square);
  board.put({ type, color: by }, from);
  return Math.max(0, gain - reply);
}

export function readPosition(moves: string[], fen?: string): Position {
  const board = new Chess(fen);
  const trails = { w: new Map<Square, { home: Square; moves: number }>(), b: new Map<Square, { home: Square; moves: number }>() };
  for (const piece of piecesOf(board.fen())) trails[piece.color].set(piece.square, { home: piece.square, moves: 0 });
  const played: Move[] = [];
  const repeats = new Map<string, number>([[positionKey(board.fen()), 1]]);
  for (const uci of moves) {
    const move = board.move(parseUci(uci));
    const key = positionKey(move.after);
    repeats.set(key, (repeats.get(key) ?? 0) + 1);
    const own = trails[move.color];
    const seen = own.get(move.from) ?? { home: move.from, moves: 0 };
    own.delete(move.from);
    own.set(move.to, { home: seen.home, moves: seen.moves + 1 });
    trails[other(move.color)].delete(move.to);
    if (isCastle(move)) {
      const [rookFrom, rookTo] = (move.isKingsideCastle() ? ['h', 'f'] : ['a', 'd']).map((f) => (f + move.from[1]) as Square);
      own.delete(rookFrom);
      own.set(rookTo, { home: rookFrom, moves: 1 });
    }
    played.push(move);
  }
  const color = board.turn();
  const rights = board.getCastlingRights(color);
  const hanging = new Map<Square, number>();
  let undeveloped = 0;
  for (const piece of piecesOf(board.fen())) {
    if (piece.color !== color || piece.type === 'k') continue;
    if ((piece.type === 'n' || piece.type === 'b') && rank(piece.square, color) === 1) undeveloped++;
    if (piece.type === 'p') continue;
    const risk = exchange(board, piece.square, other(color));
    if (risk >= 2) hanging.set(piece.square, risk);
  }
  return {
    board,
    color,
    moveNumber: board.moveNumber(),
    legal: new Map(board.moves({ verbose: true }).map((move) => [toUci(move), move])),
    last: played.at(-1) ?? null,
    lastOwn: played.at(-2) ?? null,
    trail: trails[color],
    canCastle: rights.k || rights.q,
    undeveloped,
    hanging,
    history: played,
    seen: repeats,
  };
}

/** 1 through move 8, fading to 0 by move 13. */
export const openingWeight = (position: Position) => Math.min(1, Math.max(0, (13 - position.moveNumber) / 5));

function openingBias(position: Position, move: Move, forcing: boolean): number {
  const { color, canCastle, undeveloped } = position;
  if (isCastle(move)) return 30;
  const seen = position.trail.get(move.from);
  const home = rank(move.from, color) === 1;
  switch (move.piece) {
    case 'p': {
      if (forcing) return 0;
      const f = file(move.from);
      if (f === 3 || f === 4) return rank(move.to, color) >= 4 ? 14 : 8;
      if (f === 2) return 6;
      if (f === 0 || f === 7) return move.isBigPawn() ? -18 : -10;
      return f === 5 && canCastle && position.moveNumber <= 5 ? -10 : 0;
    }
    case 'n':
    case 'b': {
      if (forcing) return 0;
      if (seen && seen.moves > 0 && move.to === seen.home) return -40;
      if (home && !seen?.moves) return file(move.to) === 0 || file(move.to) === 7 ? 4 : 20;
      if (seen?.moves && undeveloped > 0 && position.moveNumber <= 8) return -20;
      return 0;
    }
    case 'r':
      return canCastle && !forcing ? -45 : 0;
    case 'q':
      if (forcing) return 0;
      return position.moveNumber <= 6 || undeveloped >= 2 ? (seen?.moves ? -30 : -20) : -8;
    case 'k':
      return canCastle && !position.board.isCheck() ? -55 : 0;
    default: {
      const never: never = move.piece;
      return never;
    }
  }
}

/** Board features of one legal move. `after` is a scratch board reused across calls. */
export function traitsOf(position: Position, move: Move, after: Chess): Traits {
  const { color, board } = position;
  const enemy = other(color);
  after.load(move.after, { skipValidation: true });
  const placed = move.promotion ?? move.piece;
  const risk = placed === 'k' ? 0 : exchange(after, move.to, enemy);
  const taken = move.captured ? VALUE[move.captured] : 0;
  const gain = move.captured ? taken - risk : 0;
  const donated = risk - taken - (position.hanging.get(move.from) ?? 0);
  const check = move.san.includes('+') || move.san.includes('#');
  let threat = 0;
  for (const target of piecesOf(move.after)) {
    if (target.color !== enemy || target.type === 'k' || target.type === 'p') continue;
    if (!after.attackers(target.square, color).includes(move.to)) continue;
    if (VALUE[target.type] > VALUE[placed] || !after.isAttacked(target.square, enemy)) threat = Math.max(threat, VALUE[target.type]);
  }
  const escaping = position.hanging.has(move.from) || board.isCheck();
  const forcing = Boolean(move.captured) || check || escaping || Boolean(move.promotion);
  const bias = openingBias(position, move, forcing) * openingWeight(position);
  const back = position.lastOwn?.to === move.from && position.lastOwn.from === move.to && move.piece !== 'k';
  const underpromotion = Boolean(move.promotion && move.promotion !== 'q');
  const kingWalk =
    move.piece === 'k' &&
    !isCastle(move) &&
    rank(move.to, color) > 1 &&
    position.board.findPiece({ type: 'q', color: enemy }).length > 0;
  const aimless = underpromotion || (!forcing && (back || bias <= -25 || kingWalk));
  return { gain, risk, donated, check, threat, bias, aimless };
}

/** Whether `move` rescues one of the mover's hanging pieces. */
export function rescues(position: Position, move: Move, after: Chess): number {
  if (!position.hanging.size) return 0;
  after.load(move.after, { skipValidation: true });
  let saved = 0;
  for (const [square, risk] of position.hanging) {
    const now = square === move.from ? move.to : square;
    if (exchange(after, now, other(position.color)) < risk / 2) saved = Math.max(saved, risk);
  }
  return saved;
}
