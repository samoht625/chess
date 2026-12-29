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
  body: string;
  lesson: string;
  bestSan: string;
  bestUci: string;
  before: Score;
  after: Score;
  /** Engine line in UCI, starting with the best move. */
  bestLine: string[];
  /** The opponent's strongest answer to the move played. */
  refutation: string | null;
}

export interface Review {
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
  moves: MoveRecord[];
  clocks: Record<Color, number>;
}
