import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import type { Color } from './types.ts';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const PIECE_NAME: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

export const other = (color: Color): Color => (color === 'w' ? 'b' : 'w');
export const turnOf = (fen: string) => fen.split(' ')[1] as Color;
export const parseUci = (uci: string) => ({
  from: uci.slice(0, 2) as Square,
  to: uci.slice(2, 4) as Square,
  promotion: uci[4] as PieceSymbol | undefined,
});
export const toUci = (move: Move) => move.from + move.to + (move.promotion ?? '');

/** "14." for White's moves and "14…" for Black's; `ply` counts from zero. */
export const moveLabel = (ply: number) => `${Math.floor(ply / 2) + 1}${ply % 2 ? '…' : '.'}`;

export interface BoardPiece {
  color: Color;
  type: PieceSymbol;
  square: Square;
}

export function piecesOf(fen: string): BoardPiece[] {
  const pieces: BoardPiece[] = [];
  let rank = 8;
  let file = 0;
  for (const char of fen.split(' ')[0]) {
    if (char === '/') {
      rank--;
      file = 0;
    } else if (char >= '1' && char <= '8') {
      file += Number(char);
    } else {
      const type = char.toLowerCase() as PieceSymbol;
      pieces.push({ color: char === type ? 'b' : 'w', type, square: ('abcdefgh'[file++] + rank) as Square });
    }
  }
  return pieces;
}

const FULL_SET: [PieceSymbol, number][] = [
  ['q', 1],
  ['r', 2],
  ['b', 2],
  ['n', 2],
  ['p', 8],
];

/** Pieces `color` has taken, strongest first, and its lead in pawns. */
export function captured(fen: string, color: Color): { taken: PieceSymbol[]; lead: number } {
  const count = { w: {} as Record<string, number>, b: {} as Record<string, number> };
  let lead = 0;
  for (const piece of piecesOf(fen)) {
    count[piece.color][piece.type] = (count[piece.color][piece.type] ?? 0) + 1;
    lead += VALUE[piece.type] * (piece.color === color ? 1 : -1);
  }
  const theirs = count[other(color)];
  const taken = FULL_SET.flatMap(([type, full]) => {
    // A promoted piece hides a lost pawn, so count it back among the pawns.
    const promoted =
      type === 'p' ? FULL_SET.reduce((n, [t, f]) => n + (t === 'p' ? 0 : Math.max(0, (theirs[t] ?? 0) - f)), 0) : 0;
    return Array<PieceSymbol>(Math.max(0, full - (theirs[type] ?? 0) - promoted)).fill(type);
  });
  return { taken, lead };
}

/** Whether `color` still has enough material to win on time. */
export function canMate(fen: string, color: Color): boolean {
  const own = piecesOf(fen).filter((piece) => piece.color === color && piece.type !== 'k');
  if (own.some((piece) => 'prq'.includes(piece.type))) return true;
  return own.length > 1;
}

export interface Step {
  san: string;
  uci: string;
  fen: string;
  move: Move;
}

/** Play out UCI moves from a position, stopping at the first illegal one. */
export function playLine(fen: string, ucis: string[]): Step[] {
  const chess = new Chess(fen);
  const steps: Step[] = [];
  for (const uci of ucis) {
    try {
      const move = chess.move(parseUci(uci));
      steps.push({ san: move.san, uci, fen: chess.fen(), move });
    } catch {
      break;
    }
  }
  return steps;
}
