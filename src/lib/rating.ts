import type { Outcome } from './types.ts';

export const MIN_ELO = 600;
export const MAX_ELO = 2800;
export const DEFAULT_RATING = 1200;
const K = 32;

const SCORE: Record<Outcome, number> = { win: 1, draw: 0.5, loss: 0 };

export const clampElo = (elo: number) => Math.min(MAX_ELO, Math.max(MIN_ELO, Math.round(elo)));

export function updateRating(rating: number, opponent: number, outcome: Outcome): number {
  const expected = 1 / (1 + 10 ** ((opponent - rating) / 400));
  return Math.max(100, Math.round(rating + K * (SCORE[outcome] - expected)));
}

export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');

export const PRESETS = [
  { elo: 600, label: 'Beginner' },
  { elo: 1000, label: 'Casual' },
  { elo: 1400, label: 'Club' },
  { elo: 1800, label: 'Strong club' },
  { elo: 2200, label: 'Master' },
  { elo: 2600, label: 'Grandmaster' },
];

export function levelName(elo: number): string {
  if (elo < 800) return 'Beginner';
  if (elo < 1200) return 'Casual player';
  if (elo < 1600) return 'Club player';
  if (elo < 2000) return 'Strong club player';
  if (elo < 2400) return 'Master';
  return 'Grandmaster';
}
