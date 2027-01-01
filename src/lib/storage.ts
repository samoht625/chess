import { platform } from '../platform.ts';
import { DEFAULT_RATING } from './rating.ts';
import { NO_STREAK, type Streak } from './streak.ts';
import { type ActiveGame, type Color, type GameRecord, REVIEW_VERSION } from './types.ts';

const KEY = 'chess.v1';
const MAX_GAMES = 40;

export interface Saved {
  rating: number;
  games: GameRecord[];
  streak: Streak;
  sound: boolean;
  haptics: boolean;
  opponent: number;
  matchRating: boolean;
  side: Color | 'random';
  active: ActiveGame | null;
}

const DEFAULTS: Saved = {
  rating: DEFAULT_RATING,
  games: [],
  streak: NO_STREAK,
  sound: true,
  haptics: true,
  opponent: DEFAULT_RATING,
  matchRating: true,
  side: 'random',
  active: null,
};

const store = () => platform.store ?? localStorage;

export function load(): Saved {
  try {
    const saved: Saved = { ...DEFAULTS, ...JSON.parse(store().getItem(KEY) ?? '{}') };
    const games = saved.games.map((game) =>
      // Lesson results point at the moments of the review they were earned in.
      game.review && game.review.version !== REVIEW_VERSION
        ? { ...game, review: undefined, lessons: undefined, reviewed: undefined }
        : game,
    );
    return { ...saved, games };
  } catch {
    return DEFAULTS;
  }
}

export function save(saved: Saved) {
  const games = saved.games.slice(0, MAX_GAMES);
  try {
    store().setItem(KEY, JSON.stringify({ ...saved, games }));
  } catch {
    // Storage can be full or blocked in private browsing; the game still works without it.
  }
}
