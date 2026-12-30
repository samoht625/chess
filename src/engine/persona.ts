/** A repeatable random source, so an opponent keeps its character across reloads. */
export function seeded(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Style = 'attacker' | 'solid' | 'trader' | 'trickster' | 'strategist';

/** One opponent's character for a game. */
export interface Persona {
  seed: string;
  name: string;
  elo: number;
  style: Style;
  /** -1 cautious to 1 aggressive. */
  aggression: number;
  /** -1 keeps pieces on to 1 trades them off. */
  trading: number;
  /** How strongly attention stays near the last move, 0 to 1. */
  focus: number;
  /** Multiplier on thinking time. */
  pace: number;
  /** How long it plays on when lost, 0 to 1. */
  grit: number;
  /** Willingness to agree a draw, 0 to 1. */
  drawish: number;
  /** Picks this opponent's favourite openings. */
  repertoire: number;
}

const NAMES = [
  'Maya', 'Leo', 'Nina', 'Omar', 'Iris', 'Theo', 'Lena', 'Ravi', 'Clara', 'Jonah',
  'Sofia', 'Milo', 'Hana', 'Felix', 'Rosa', 'Eli', 'Nora', 'Kofi', 'Ada', 'Bruno',
  'Yuki', 'Sam', 'Ines', 'Pablo', 'Zoe', 'Arlo', 'Mei', 'Luca', 'Priya', 'Owen',
  'Tess', 'Hugo', 'Amara', 'Finn', 'Lila', 'Dario', 'Esme', 'Kai', 'Vera', 'Nico',
];

const STYLES: Record<Style, { aggression: number; trading: number; focus: number; pace: number; grit: number; drawish: number }> = {
  attacker: { aggression: 0.9, trading: -0.5, focus: 0.7, pace: 0.9, grit: 0.7, drawish: 0.25 },
  solid: { aggression: -0.8, trading: 0.3, focus: 0.3, pace: 1.15, grit: 0.5, drawish: 0.75 },
  trader: { aggression: -0.2, trading: 0.9, focus: 0.5, pace: 0.95, grit: 0.4, drawish: 0.65 },
  trickster: { aggression: 0.5, trading: -0.8, focus: 0.6, pace: 0.85, grit: 0.95, drawish: 0.15 },
  strategist: { aggression: 0, trading: 0, focus: 0.2, pace: 1.2, grit: 0.45, drawish: 0.5 },
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function personaFor(elo: number, seed: string): Persona {
  const random = seeded(seed);
  const jitter = (spread: number) => (random() - 0.5) * 2 * spread;
  const name = NAMES[Math.floor(random() * NAMES.length)];
  const styles = Object.keys(STYLES) as Style[];
  const style = styles[Math.floor(random() * styles.length)];
  const base = STYLES[style];
  return {
    seed,
    name,
    elo,
    style,
    aggression: clamp(base.aggression + jitter(0.25), -1, 1),
    trading: clamp(base.trading + jitter(0.25), -1, 1),
    focus: clamp(base.focus + jitter(0.2), 0, 1),
    pace: base.pace + jitter(0.1),
    grit: clamp(base.grit + jitter(0.2), 0, 1),
    drawish: clamp(base.drawish + jitter(0.2), 0, 1),
    repertoire: Math.floor(random() * 1e9),
  };
}

/** The opponent's seed for a game; older saves fall back to the game id. */
export const opponentSeed = (game: { id: string; opponent?: string }) => game.opponent ?? game.id;

/** 0 at 600 and 1 at 2800. */
export const skillOf = (elo: number) => clamp((elo - 600) / 2200, 0, 1);
