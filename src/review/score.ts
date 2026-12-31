import { Chess } from 'chess.js';
import type { PvLine } from '../engine/engine.ts';
import { turnOf } from '../lib/chess.ts';
import type { Color, Score, Tag } from '../lib/types.ts';
import { MARK_THRESHOLDS } from './config.ts';

/** Lichess's win-probability curve, in percent, fitted on real games. */
export function winPercent({ cp, mate }: Score): number {
  if (mate !== null) return mate > 0 ? 100 : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/** Points of winning chance given up between two scores from the same side. */
export const lossBetween = (best: Score, after: Score) => Math.max(0, winPercent(best) - winPercent(after));

export const flip = ({ cp, mate }: Score): Score => ({ cp: cp === 0 ? 0 : -cp, mate: mate === null ? null : -mate });

export const isMating = ({ mate }: Score) => mate !== null && mate > 0;
export const isMated = ({ mate }: Score) => mate !== null && mate < 0;
/** Moves to mate, whichever side mates. A finished game counts as one. */
export const mateIn = ({ mate }: Score) => Math.max(1, Math.ceil(Math.abs(mate ?? 0)));
export const isWinning = (score: Score) => (score.mate !== null ? score.mate > 0 : score.cp >= 300);

export function formatScore({ cp, mate }: Score): string {
  if (mate !== null) return Math.abs(mate) < 1 ? '#' : `${mate < 0 ? '−' : ''}M${Math.abs(mate)}`;
  const pawns = Math.abs(cp / 100).toFixed(1);
  return `${pawns === '0.0' ? '' : cp > 0 ? '+' : '−'}${pawns}`;
}

/** An engine line's score, turned to Tido's side. */
export function userScore(line: PvLine | undefined, fen: string, user: Color): Score {
  if (!line) return { cp: 0, mate: null };
  const score = { cp: line.cp ?? 0, mate: line.mate };
  return turnOf(fen) === user ? score : flip(score);
}

export type GameEnd = 'checkmate' | 'stalemate' | 'draw';

const ends = new Map<string, GameEnd | null>();

/** How the game stands finished in this position, if it does. */
export function endOf(fen: string): GameEnd | null {
  const known = ends.get(fen);
  if (known !== undefined) return known;
  const chess = new Chess(fen, { skipValidation: true });
  const end: GameEnd | null = chess.isCheckmate()
    ? 'checkmate'
    : chess.isStalemate()
      ? 'stalemate'
      : chess.isInsufficientMaterial()
        ? 'draw'
        : null;
  if (ends.size > 2000) ends.clear();
  ends.set(fen, end);
  return end;
}

/** The score of a finished position, from Tido's side. */
export function finalScore(fen: string, user: Color): Score | null {
  const end = endOf(fen);
  if (!end) return null;
  if (end === 'checkmate') return { cp: 0, mate: turnOf(fen) === user ? -0.5 : 0.5 };
  return { cp: 0, mate: null };
}

export const isEven = (score: Score) => score.mate === null && Math.abs(score.cp) < 30;

/** How the position stands, in words, from a score on Tido's side. */
export function standing(score: Score, opponent: string, end: GameEnd | null = null): string {
  if (end === 'checkmate' || (score.mate !== null && Math.abs(score.mate) < 1)) return 'Checkmate';
  if (end === 'stalemate') return 'Stalemate';
  if (end === 'draw') return 'Draw';
  if (score.mate !== null) return score.mate > 0 ? `You mate in ${score.mate}` : `${opponent} mates in ${-score.mate}`;
  const size = Math.abs(score.cp);
  if (size < 30) return 'Even';
  const who = score.cp > 0 ? 'You’re' : `${opponent} is`;
  if (size < 100) return `${who} slightly better`;
  if (size < 300) return `${who} better`;
  return `${who} winning`;
}

/** The same, to follow "you would be". */
export function standingAfter(score: Score): string {
  if (score.mate !== null) {
    if (Math.abs(score.mate) < 1) return score.mate > 0 ? 'the winner' : 'checkmated';
    return score.mate > 0 ? `mating in ${score.mate}` : `mated in ${-score.mate}`;
  }
  const size = Math.abs(score.cp);
  if (size < 30) return 'level';
  const ahead = score.cp > 0;
  if (size < 100) return ahead ? 'slightly better' : 'slightly worse';
  if (size < 300) return ahead ? 'better' : 'worse';
  return ahead ? 'winning' : 'losing';
}

/** The mark on a move of his in the full game. */
export function tagForLoss(loss: number): Tag | null {
  if (loss >= MARK_THRESHOLDS.blunder) return 'Blunder';
  if (loss >= MARK_THRESHOLDS.mistake) return 'Mistake';
  if (loss >= MARK_THRESHOLDS.inaccuracy) return 'Inaccuracy';
  return null;
}

export const TAG_MARK: Record<Tag, string> = { Blunder: '??', Mistake: '?', 'Missed Win': '?', Inaccuracy: '?!' };
