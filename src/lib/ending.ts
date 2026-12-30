import type { Square } from 'chess.js';
import { personaFor } from '../engine/persona.ts';
import { other, piecesOf } from './chess.ts';
import type { Color, EndReason, GameRecord, Outcome, Review } from './types.ts';

/** How long the move that ends the game takes to reach its square. Matches `.board.final` in styles.css. */
export const GLIDE_MS = 380;
/** How long the final position stays clear before the result appears. */
export const HOLD_MS = 850;
export const REDUCED_HOLD_MS = 400;

export interface Ending {
  outcome: Outcome;
  reason: EndReason;
}

export type Emblem = 'crown' | 'mate' | 'clock' | 'flag' | 'half';

export interface KingMark {
  square: Square;
  tone: 'winner' | 'mated' | 'fallen' | 'draw';
  emblem: Emblem;
}

/** Whether a move on the board ended the game, as opposed to the clock or a button. */
export function endedByMove(reason: EndReason): boolean {
  switch (reason) {
    case 'checkmate':
    case 'stalemate':
    case 'repetition':
    case 'fifty-move rule':
    case 'insufficient material':
      return true;
    case 'resignation':
    case 'timeout':
    case 'agreement':
      return false;
    default: {
      const unknown: never = reason;
      return unknown;
    }
  }
}

export function reasonText(reason: EndReason): string {
  switch (reason) {
    case 'timeout':
      return 'on time';
    case 'fifty-move rule':
      return 'by the fifty-move rule';
    case 'repetition':
      return 'by threefold repetition';
    case 'checkmate':
    case 'resignation':
    case 'stalemate':
    case 'insufficient material':
    case 'agreement':
      return `by ${reason}`;
    default: {
      const unknown: never = reason;
      return unknown;
    }
  }
}

const HEADLINE: Record<Outcome, string> = { win: 'You won!', loss: 'You lost', draw: 'Draw' };

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

export function endingText({ outcome, reason, moves, elo, opponent }: Pick<GameRecord, 'outcome' | 'reason' | 'moves' | 'elo' | 'opponent'>) {
  const length = count(Math.ceil(moves.length / 2), 'move');
  const name = opponent ? personaFor(elo, opponent).name : 'Stockfish';
  if (outcome === 'loss' && reason === 'checkmate') return { title: 'Checkmate', detail: `by ${name} ${elo} · ${length}` };
  if (outcome === 'win' && reason === 'resignation') return { title: HEADLINE.win, detail: `${name} resigned · ${length}` };
  return { title: HEADLINE[outcome], detail: `${reasonText(reason)} · ${length}` };
}

/** The losing side's emblem, or the shared one after a draw. */
function loserEmblem(reason: EndReason): Emblem {
  if (reason === 'checkmate') return 'mate';
  return reason === 'timeout' ? 'clock' : 'flag';
}

/** The emblem that stands for the whole game on the result card. */
export function resultEmblem({ outcome, reason }: Ending): Emblem {
  if (outcome === 'draw') return 'half';
  return outcome === 'win' ? 'crown' : loserEmblem(reason);
}

export function kingMarks(fen: string, user: Color, { outcome, reason }: Ending): KingMark[] {
  const loser = outcome === 'loss' ? user : other(user);
  return piecesOf(fen)
    .filter((piece) => piece.type === 'k')
    .map(({ square, color }): KingMark => {
      if (outcome === 'draw') return { square, tone: 'draw', emblem: 'half' };
      if (color !== loser) return { square, tone: 'winner', emblem: 'crown' };
      return { square, tone: reason === 'checkmate' ? 'mated' : 'fallen', emblem: loserEmblem(reason) };
    });
}

/** Names what the review holds, once that is known. */
export function reviewLabel(review: Review | undefined, failed: boolean): string {
  if (!review) return failed ? 'Review game' : 'Review mistakes';
  return review.moments.length ? `Review ${count(review.moments.length, 'mistake')}` : 'Review game';
}
