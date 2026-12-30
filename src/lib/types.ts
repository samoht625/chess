export type Color = 'w' | 'b';
export type Outcome = 'win' | 'loss' | 'draw';
export type EndReason =
  | 'checkmate'
  | 'resignation'
  | 'timeout'
  | 'stalemate'
  | 'repetition'
  | 'fifty-move rule'
  | 'insufficient material'
  | 'agreement';

export interface MoveRecord {
  san: string;
  uci: string;
  /** Position after the move. */
  fen: string;
  /** Time left for the player who moved, in milliseconds. */
  clock: number;
  spent: number;
}

/** A score from Tido's side of the board. `mate` is positive when he is mating. */
export interface Score {
  cp: number;
  mate: number | null;
}

export type Tag = 'Blunder' | 'Mistake' | 'Missed Win' | 'Inaccuracy';

export interface Moment {
  /** Index of Tido's move in the game. */
  ply: number;
  tag: Tag;
  title: string;
  /** What is wrong with the move, in words that `refutationLine` shows on the board. */
  problem: string;
  /** What the better move does, in words that `bestLine` shows on the board. */
  solution: string;
  lesson: string;
  bestSan: string;
  before: Score;
  after: Score;
  /** Engine line in UCI, starting with the best move. */
  bestLine: string[];
  /** Engine line in UCI that punishes the move played, starting with the opponent's answer. */
  refutationLine: string[];
}

/** Raise this when `Review` changes shape, so saved games are analysed again. */
export const REVIEW_VERSION = 2;

export interface Review {
  version: number;
  /** In game order. */
  moments: Moment[];
  /** One score per position, starting with the initial one. */
  scores: Score[];
  accuracy: number;
}

export interface GameRecord {
  id: string;
  date: number;
  color: Color;
  elo: number;
  /** Seed of the opponent's character. */
  opponent?: string;
  moves: MoveRecord[];
  outcome: Outcome;
  reason: EndReason;
  ratingBefore: number;
  ratingAfter: number;
  review?: Review;
}

export interface ActiveGame {
  id: string;
  color: Color;
  elo: number;
  /** Seed of the opponent's character. */
  opponent?: string;
  moves: MoveRecord[];
  clocks: Record<Color, number>;
}
