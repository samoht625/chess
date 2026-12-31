import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import { type BoardPiece, other, PIECE_NAME, piecesOf, type Step, toUci, turnOf, VALUE } from '../lib/chess.ts';
import type { Color } from '../lib/types.ts';

/** Remembers the result of `compute` for each key, forgetting everything once it grows large. */
export function memo<T>(compute: (key: string) => T, limit = 600): (key: string) => T {
  const known = new Map<string, T>();
  return (key) => {
    if (known.has(key)) return known.get(key)!;
    const value = compute(key);
    if (known.size >= limit) known.clear();
    known.set(key, value);
    return value;
  };
}

export const board = (fen: string) => new Chess(fen, { skipValidation: true });

export const list = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

export const named = (type: PieceSymbol, square: string) => `${PIECE_NAME[type]} on ${square}`;

export const isCheck = (san: string) => /[+#]/.test(san);
export const isMate = (san: string) => san.endsWith('#');

/** The square of the piece a capture takes, which differs from where the capturer lands only en passant. */
export const takenSquare = (move: Move): Square => (move.isEnPassant() ? ((move.to[0] + move.from[1]) as Square) : move.to);

export interface MateThreat {
  from: Square;
  to: Square;
  san: string;
  uci: string;
  piece: PieceSymbol;
}

const matesAgain = memo<MateThreat[]>((fen) => {
  const chess = board(fen);
  if (chess.isCheck()) return [];
  try {
    chess.setTurn(other(chess.turn()));
  } catch {
    return [];
  }
  return chess
    .moves()
    .filter(isMate)
    .map((san) => {
      const move = chess.move(san);
      chess.undo();
      return { from: move.from, to: move.to, san: move.san, uci: toUci(move), piece: move.piece };
    });
});

/**
 * A mate the side that just moved could deliver at once, were it to move again.
 * Prefers a mate by the piece on `prefer`. None when that side gave check.
 */
export function mateThreat(fen: string, prefer?: string): MateThreat | null {
  const mates = matesAgain(fen);
  return mates.find((mate) => mate.from === prefer) ?? mates[0] ?? null;
}

export interface Target {
  square: Square;
  /** Null for a threatened mate. */
  type: PieceSymbol | null;
}

const worth = (type: PieceSymbol) => (type === 'k' ? 99 : VALUE[type]);

/** Valuable or loose enemy pieces attacked by the piece that just moved, most valuable first. */
export function pieceTargets(step: Step): BoardPiece[] {
  const chess = board(step.fen);
  const attacker = step.move.color;
  const own = VALUE[step.move.promotion ?? step.move.piece];
  return piecesOf(step.fen)
    .filter(({ color, type, square }) => {
      if (color === attacker || !chess.attackers(square, attacker).includes(step.move.to)) return false;
      if (type === 'k' || VALUE[type] > own) return true;
      return type !== 'p' && chess.attackers(square, color).length === 0;
    })
    .sort((a, b) => worth(b.type) - worth(a.type));
}

/**
 * What the piece that just moved hits at once. A mate it threatens counts as a target,
 * so one loose piece and a mate threat make a fork.
 */
export function forkTargets(step: Step): Target[] {
  const targets: Target[] = pieceTargets(step).map(({ square, type }) => ({ square, type }));
  if (targets.length === 1 && targets[0].type !== 'k' && !isCheck(step.san)) {
    const mate = mateThreat(step.fen, step.move.to);
    if (mate && mate.from === step.move.to) targets.push({ square: mate.to, type: null });
  }
  return targets;
}

/** "the knight on e5 and mate on f2" */
export function targetWords(targets: Target[], article = 'the'): string {
  return list(targets.slice(0, 3).map(({ square, type }) => (type ? `${article} ${named(type, square)}` : `mate on ${square}`)));
}

export interface Threat {
  from: Square;
  to: Square;
  /** The piece that will be taken, or null for mate. */
  type: PieceSymbol | null;
  /** The side making the threat. */
  by: Color;
  san?: string;
}

/**
 * What the side that just moved is about to do: mate in one, then each piece it goes on to take
 * within its next two moves of `ahead` and attacks now. At most two, mate first.
 */
export function threatsAfter(step: Step, ahead: Step[]): Threat[] {
  if (isMate(step.san)) return [];
  const by = step.move.color;
  const threats: Threat[] = [];
  const mate = isCheck(step.san) ? null : mateThreat(step.fen, step.move.to);
  if (mate) threats.push({ from: mate.from, to: mate.to, type: null, by, san: mate.san });

  const chess = board(step.fen);
  const taken: Threat[] = [];
  const moved = new Set<Square>();
  for (let i = 0; i < Math.min(ahead.length, 4); i++) {
    const { move } = ahead[i];
    if (move.color === by && move.captured) {
      const square = takenSquare(move);
      const now = chess.get(square);
      if (now && now.color !== by && now.type === move.captured && !moved.has(square) && !threats.some((t) => t.to === square)) {
        if (chess.attackers(square, by).includes(move.from) && !taken.some((t) => t.to === square)) {
          taken.push({ from: move.from, to: square, type: move.captured, by });
        }
      }
    }
    if (move.color !== by) moved.add(move.from);
  }
  taken.sort((a, b) => VALUE[b.type!] - VALUE[a.type!]);
  return [...threats, ...taken].slice(0, 2);
}

/** "the knight on e5" or "mate on f2" */
export const threatWords = ({ type, to }: Threat) => (type ? `the ${named(type, to)}` : `mate on ${to}`);

/** Material that changed hands with this move, from Tido's side. */
export function swingOf(step: Step, user: Color): number {
  const { captured, color } = step.move;
  if (!captured) return 0;
  return VALUE[captured] * (color === user ? 1 : -1);
}

export const sideName = (fen: string) => (turnOf(fen) === 'w' ? 'White' : 'Black');
