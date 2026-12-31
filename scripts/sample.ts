/** The sample game of docs/review-mockups, rebuilt as a saved game with a review of the current version. */
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { personaFor } from '../src/engine/persona.ts';
import { START_FEN, toUci } from '../src/lib/chess.ts';
import { type GameRecord, type Moment, type MoveRecord, REVIEW_VERSION, type Score } from '../src/lib/types.ts';
import { explain } from '../src/review/explain.ts';
import { lossBetween } from '../src/review/score.ts';

interface Sample {
  color: 'w';
  opponent: { name: string; elo: number };
  outcome: 'loss';
  reason: 'checkmate';
  ratingBefore: number;
  ratingAfter: number;
  moves: string[];
  review: { accuracy: number; scores: Score[]; moments: Moment[] };
}

export const sample: Sample = JSON.parse(readFileSync(new URL('../docs/review-mockups/sample-game.json', import.meta.url), 'utf8'));

export function gameFrom(sans: string[], spent: Record<number, number> = {}): MoveRecord[] {
  const chess = new Chess();
  const clocks = { w: 600_000, b: 600_000 };
  return sans.map((san, ply) => {
    const move = chess.move(san);
    const time = spent[ply] ?? 8000;
    clocks[move.color] = Math.max(1000, clocks[move.color] - time);
    return { san: move.san, uci: toUci(move), fen: chess.fen(), clock: clocks[move.color], spent: time };
  });
}

export function ucis(fen: string, sans: string): string[] {
  const chess = new Chess(fen);
  return sans
    .split(' ')
    .filter(Boolean)
    .map((san) => toUci(chess.move(san)));
}

export const cp = (value: number): Score => ({ cp: value, mate: null });
export const mate = (n: number): Score => ({ cp: 0, mate: n });

/** A seed that gives the opponent this name. */
export function seedFor(name: string, elo: number): string {
  for (let i = 0; ; i++) if (personaFor(elo, `seed-${i}`).name === name) return `seed-${i}`;
}

export function sampleRecord(date = Date.now()): GameRecord {
  const moves = gameFrom(sample.moves, { 12: 4000, 16: 11_000, 44: 6000 });
  const moments = sample.review.moments.map(({ ply, before, after, bestLine, refutationLine }) =>
    explain({
      color: sample.color,
      moves,
      ply,
      fen: moves[ply - 1]?.fen ?? START_FEN,
      before,
      after,
      drop: lossBetween(before, after),
      bestLine,
      replyLine: refutationLine,
      opponent: sample.opponent.name,
    }),
  );
  return {
    id: 'sample',
    date,
    color: sample.color,
    elo: sample.opponent.elo,
    opponent: seedFor(sample.opponent.name, sample.opponent.elo),
    moves,
    outcome: sample.outcome,
    reason: sample.reason,
    ratingBefore: sample.ratingBefore,
    ratingAfter: sample.ratingAfter,
    review: { version: REVIEW_VERSION, moments, scores: sample.review.scores, accuracy: sample.review.accuracy },
  };
}
