import { type Haptic, platform } from '../platform.ts';
import type { Outcome } from './types.ts';

/** Least time between two light ticks, in milliseconds. */
const TICK_GAP = 70;
/** How long a stronger moment keeps light ticks away. */
const HOLD = 220;

/** Turns what happens on the board into a few well-spaced taps. */
export class Feel {
  private now: () => number;
  private play: (kind: Haptic) => void;
  private quietUntil = -Infinity;

  constructor(
    now: () => number = () => performance.now(),
    play: (kind: Haptic) => void = (kind) => platform.haptic(kind),
  ) {
    this.now = now;
    this.play = play;
  }

  private tick(kind: Haptic) {
    const t = this.now();
    if (t < this.quietUntil) return;
    this.quietUntil = t + TICK_GAP;
    this.play(kind);
  }

  private strike(kind: Haptic) {
    this.quietUntil = this.now() + HOLD;
    this.play(kind);
  }

  /** A finger came down on a piece. */
  pickup() {
    this.tick('pickup');
  }

  /** A move was played in a game. The opponent's quiet moves are only heard. */
  move(san: string, own: boolean) {
    // The result follows at once and speaks for this move.
    if (san.includes('#')) return;
    if (san.includes('+')) this.strike('check');
    else if (san.includes('x')) this.strike('capture');
    else if (own) this.tick('drop');
  }

  /** A dragged piece went back where it came from. */
  putBack() {
    this.tick('drop');
  }

  end(outcome: Outcome) {
    this.strike(outcome);
  }

  lowTime() {
    this.strike('lowtime');
  }

  /** One step along a line. */
  step() {
    this.tick('step');
  }

  /** A piece was played on the review board. */
  answer() {
    this.tick('drop');
  }

  /** A question in a lesson was solved. */
  found() {
    this.strike('found');
  }
}

export const feel = new Feel();
