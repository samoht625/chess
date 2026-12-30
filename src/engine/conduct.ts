import type { OpponentMove } from './opponent.ts';
import { skillOf, type Persona } from './persona.ts';

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** A right-skewed spread around 1, like the time people take over a move. */
function spread(random: () => number, width: number): number {
  const u = Math.max(1e-6, random());
  const normal = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
  return Math.exp(clamp(normal, -2, 2.2) * width);
}

export interface Moment {
  persona: Persona;
  /** Plies played before this move. */
  ply: number;
  book: boolean;
  /** Whether the opponent left its book on this move. */
  leftBook: boolean;
  choice: OpponentMove | null;
  /** Score on its previous turn. */
  before: number | null;
  /** Whether the last move was the reply it expected. */
  expected: boolean | null;
  clockMs: number;
  /** The player's recent time per move. */
  rivalPace: number | null;
}

/** How long the opponent takes over a move, in milliseconds. */
export function thinkTime(moment: Moment, random: () => number = Math.random): number {
  const { persona, ply, book, choice, before } = moment;
  const skill = skillOf(persona.elo);
  let ms: number;
  if (book) {
    ms = (ply < 4 ? 420 : 560) * spread(random, 0.3);
  } else if (choice?.reflex) {
    ms = 380 * spread(random, 0.25);
  } else {
    const sharp = choice?.sharpness ?? 0.3;
    ms = 750 + 1100 * sharp * lerp(0.7, 1.2, skill);
    if (choice?.pressured) ms += 350;
    if (moment.leftBook) ms += 500;
    if (moment.expected === true) ms *= 0.7;
    else if (moment.expected === false) ms *= 1.15;
    if (choice && before !== null) {
      const swing = Math.abs(choice.score - before);
      if (swing > 150) ms += Math.min(1200, swing * 2);
    }
    // Decided games and late endgames go quicker.
    if (choice && Math.abs(choice.score) > 700) ms *= 0.7;
    if (ply > 90) ms *= 0.8;
    if (choice?.kind === 'blunder') ms *= 0.85;
    ms *= spread(random, 0.35);
    // Now and then a player sinks into a long think.
    if (sharp > 0.4 && random() < 0.08 + 0.08 * skill) ms += 1500 + random() * 2000;
  }
  ms *= persona.pace;
  if (moment.rivalPace !== null && !book) ms *= clamp(0.8 + moment.rivalPace / 20_000, 0.8, 1.3);
  // Hurry as the clock runs down.
  ms *= clamp(moment.clockMs / 180_000, 0.25, 1);
  return Math.round(clamp(ms, 220, Math.min(6500, Math.max(220, moment.clockMs / 12))));
}

/** Whether the opponent gives up a lost game. `scores` ends with the current one. */
export function resigns(
  persona: Persona,
  scores: number[],
  lead: number,
  ply: number,
  clockMs: number,
  rivalClockMs: number,
  random: () => number = Math.random,
): boolean {
  if (ply < 30) return false;
  const skill = skillOf(persona.elo);
  // Beginners play on until the board is nearly bare; masters resign once it is clearly lost.
  const threshold = lerp(700, 300, skill) + 150 * persona.grit;
  const patience = Math.round(lerp(6, 3, skill) + 2 * persona.grit);
  if (scores.length < patience) return false;
  if (!scores.slice(-patience).every((score) => score <= -threshold)) return false;
  if (lead > -(lerp(7, 2.5, skill) + 1.5 * persona.grit)) return false;
  // A flagging rival is a reason to keep going.
  if (rivalClockMs < 30_000 && clockMs > rivalClockMs) return false;
  const chance = lerp(0.15, 0.6, skill) * (1.4 - persona.grit);
  return random() < chance;
}

export interface DrawState {
  persona: Persona;
  score: number;
  ply: number;
  /** Material left on the board, excluding kings and pawns. */
  material: number;
  clockMs: number;
  rivalClockMs: number;
}

/** Whether the opponent accepts a draw offer. */
export function acceptsDraw(state: DrawState, random: () => number = Math.random): boolean {
  const { persona, score, ply } = state;
  if (ply < 30) return false;
  const skill = skillOf(persona.elo);
  let limit = lerp(-10, 40, persona.drawish);
  if (ply < 50) limit -= 60;
  if (state.material <= 16) limit += 25;
  if (state.clockMs < 60_000 && state.clockMs < state.rivalClockMs) limit += 60;
  if (state.rivalClockMs < 30_000 && state.clockMs > state.rivalClockMs * 2) limit -= 80;
  // Weaker players judge the position less surely.
  const judged = score + (random() - 0.5) * lerp(160, 20, skill);
  return judged <= limit;
}

/** Whether the opponent offers a draw itself. */
export function offersDraw(state: DrawState, scores: number[], random: () => number = Math.random): boolean {
  const { persona, score, ply } = state;
  if (ply < 60 || scores.length < 6) return false;
  const skill = skillOf(persona.elo);
  const flat = scores.slice(-6).every((s) => Math.abs(s) <= 40);
  const short = state.clockMs < 45_000 && score <= 20 && score > -150;
  if (!(flat && state.material <= 20) && !short) return false;
  return random() < (0.04 + 0.16 * persona.drawish) * lerp(0.5, 1.2, skill);
}
