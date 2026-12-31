import type { Square } from 'chess.js';

export type Tone = 'played' | 'best';

export interface Arrow {
  from: Square;
  to: Square;
  tone: Tone;
  /** The move is already on the board, so keep its arrow under the piece that made it. */
  made?: boolean;
  /** `threat` is thinner and stops short. `ghost` is faded. `late` appears a beat after the piece lands. */
  style?: 'threat' | 'ghost' | 'late';
}

export type MarkTone = Tone | 'good' | 'try' | 'slight';

export interface Mark {
  square: Square;
  tone: MarkTone;
  text: string;
}

export interface Ring {
  square: Square;
  tone: Tone | 'nudge';
}

export interface Swing {
  square: Square;
  /** Material won (positive) or lost. */
  points: number;
}

export interface Drawing {
  arrows: Arrow[];
  marks: Mark[];
  rings: Ring[];
  swing: Swing | null;
}

export const NOTHING: Drawing = { arrows: [], marks: [], rings: [], swing: null };
