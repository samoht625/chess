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

/** Which questions a lesson asks: punished asks for the reply first. */
export type Kind = 'punished' | 'missed' | 'quiet';

export type PatternId =
  | 'walked-into-mate'
  | 'fork'
  | 'missed-their-tactic'
  | 'allowed-check'
  | 'piece-chased'
  | 'hung-piece'
  | 'took-defended'
  | 'removed-guard'
  | 'ignored-threat'
  | 'opened-line'
  | 'missed-mate'
  | 'no-recapture'
  | 'missed-free-piece'
  | 'missed-fork'
  | 'missed-tactic'
  | 'king-in-middle'
  | 'king-cover'
  | 'behind-in-development'
  | 'lost-ground'
  | 'traded-soon'
  | 'drift'
  | 'endgame-slip';

export interface Moment {
  /** Index of Tido's move in the game. */
  ply: number;
  tag: Tag;
  title: string;
  /** What is wrong with the move, in words that `refutationLine` shows on the board. */
  problem: string;
  /** What the better move does, in words that `bestLine` shows on the board. */
  solution: string;
  /** The habit that prevents this kind of mistake. */
  lesson: string;
  bestSan: string;
  before: Score;
  after: Score;
  /** Engine line in UCI, starting with the best move. */
  bestLine: string[];
  /** Engine line in UCI that punishes the move played, starting with the opponent's answer. */
  refutationLine: string[];
  kind: Kind;
  pattern: PatternId;
  /** The pattern's line, filled in for this game. */
  happened: string;
  /** Where the move played leads, in a few words. */
  playedOutcome: string;
  /** Where the better move leads, in a few words. */
  betterOutcome: string;
}

/** `clean`: right first time. `helped`: after a hint or a miss. `shown`: he asked to see it. */
export type Answer = 'clean' | 'helped' | 'shown';

export interface LessonResult {
  /** Question 1, where it was asked. */
  reply?: Answer;
  /** Question 2. */
  better: Answer;
  tries: number;
  hints: number;
  /** When question 2 ended. */
  at: number;
}

/** Raise this when `Review` changes shape, so saved games are analysed again. */
export const REVIEW_VERSION = 3;

export interface Review {
  version: number;
  /** In game order. */
  moments: Moment[];
  /** One score per position, starting with the initial one. */
  scores: Score[];
  accuracy: number;
  /** The engine's preferred move, in SAN, by ply, for each of his moves that lost ground. */
  preferred?: Record<number, string>;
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
  /** How he did in each lesson, by the index of its moment. The first result is kept. */
  lessons?: (LessonResult | null)[];
  /** When the recap was first reached with every lesson finished. */
  reviewed?: number;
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
