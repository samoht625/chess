/**
 * The numbers the review is tuned with. Losses are in points of winning chance (differences of `winPercent`).
 * See section 14 of docs/review-mode-design.md.
 */

/** Question 2 accepts a move that loses at most this much. */
export const ACCEPT_LOSS = 4;
/** Up to here a move is playable, but there is better. */
export const WEAK_LOSS = 8;
/** A move that loses less than this counts as the best. */
export const BEST_LOSS = 1;
/** Beyond this a move is a blunder. */
export const BLUNDER_LOSS = 15;
/** Question 1 accepts a reply this close to the engine's. */
export const REPLY_SLACK = 5;
/** Under this winning chance before the move, he was already losing badly. */
export const BEHIND = 25;

/** A verdict is shown at this depth, or after this long. */
export const VERDICT_DEPTH = 10;
export const VERDICT_MS = 600;
/** A try in a lesson is judged once and for all, so it may look a little deeper within `VERDICT_MS`. */
export const TRY_DEPTH = 14;

/** A live search stops at this depth or after this long. */
export const LIVE_DEPTH = 16;
export const LIVE_MS = 1500;
export const LIVE_MS_TOUCH = 1200;
export const LIVE_MULTIPV = 3;
/** Wait after the board changes before searching. */
export const LIVE_DEBOUNCE_MS = 120;
/** Least time between screen updates from one search. */
export const UPDATE_MS = 150;
/** Positions whose results are kept. */
export const CACHE = 300;
/** Longest line while exploring, in moves. */
export const MAX_LINE = 80;

/** A move played faster than this, with a minute or more left, was rushed. */
export const RUSHED_MS = 5000;
export const RUSHED_CLOCK_MS = 60_000;
export const TIME_TROUBLE_MS = 30_000;

/** Losses from which a move of his is marked `?!`, `?` and `??` in the full game. */
export const MARK_THRESHOLDS = { inaccuracy: 3, mistake: 8, blunder: 15 } as const;

/** Longest caption, in characters, so that it takes two lines on a phone. */
export const CAPTION_MAX = 110;
/** Games looked back over when counting how often a pattern came up. */
export const HISTORY_GAMES = 10;
