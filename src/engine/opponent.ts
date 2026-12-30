import { Chess, type Move } from 'chess.js';
import type { Engine, PvLine } from './engine.ts';
import { openingWeight, readPosition, rescues, traitsOf, type Position, type Traits } from './glance.ts';
import { lure, natural, readInstinct, visibility, type Instinct } from './instinct.ts';
import { personaFor, skillOf, type Persona } from './persona.ts';

const MATE_SCORE = 2000;
const SCORE_CAP = 1500;

export interface OpponentMove {
  uci: string;
  /** Centipawns from the opponent's side, from the search that chose the move. */
  score: number;
  kind?: Intent['kind'];
  /** How hard the choice was, 0 to 1. */
  sharpness?: number;
  /** Whether the move was a recapture, a free piece or the only move. */
  reflex?: boolean;
  /** The reply the opponent expects. */
  reply?: string;
  /** Whether the player is in check or under a direct threat. */
  pressured?: boolean;
}

/** What one opponent carries from move to move in a game. */
export interface Mind {
  persona: Persona;
  /** Scores of its earlier turns. */
  scores: number[];
  /** The reply it expected after its last move. */
  expected: string | null;
  clockMs: number;
}

export const newMind = (persona: Persona): Mind => ({ persona, scores: [], expected: null, clockMs: Infinity });

export interface Level {
  depth: number;
  multiPv: number;
  /** Time budget in milliseconds. */
  time: number;
  /** How many near-best moves an ordinary choice considers. */
  choices: number;
  /** Largest centipawn loss of an ordinary move. */
  maxLoss: number;
  /** Softmax temperature in centipawns for an ordinary move. */
  temperature: number;
  /** How much the first glance sways an ordinary choice. */
  lean: number;
  /** Chance of taking a free queen, mating in one, or seeing a mate in one coming. */
  obvious: number;
  /** Chance of finding a tactic the first glance does not show. */
  tactic: number;
  /** How far below the first-glance favourite a plausible error may look. */
  slack: number;
  /** Chance that an error may put a piece where it is lost at once. */
  donate: number;
  /** Chance and largest loss of an inaccuracy or mistake. */
  mistake: number;
  mistakeMax: number;
  /** Chance and largest loss of a blunder. */
  blunder: number;
  blunderMax: number;
}

const KEYS: (keyof Level)[] = [
  'depth', 'multiPv', 'time', 'choices', 'maxLoss', 'temperature', 'lean',
  'obvious', 'tactic', 'slack', 'donate', 'mistake', 'mistakeMax', 'blunder', 'blunderMax',
];
const WHOLE = new Set<keyof Level>(['depth', 'multiPv', 'time', 'choices', 'maxLoss', 'slack', 'mistakeMax', 'blunderMax']);

/** Rating anchors, with values in the order of `KEYS`. */
const TABLE: [elo: number, ...values: number[]][] = [
  [600, 2, 10, 80, 10, 340, 240, 0.8, 0.85, 0.2, 120, 0.15, 0.55, 500, 0.3, 900],
  [1000, 2, 10, 100, 9, 250, 150, 0.65, 0.93, 0.32, 105, 0.04, 0.45, 380, 0.18, 750],
  [1200, 3, 10, 120, 7, 165, 90, 0.48, 0.97, 0.45, 95, 0.01, 0.33, 290, 0.09, 580],
  [1400, 4, 9, 150, 6, 140, 75, 0.4, 0.985, 0.52, 88, 0.005, 0.28, 265, 0.07, 520],
  [1800, 6, 7, 400, 5, 100, 50, 0.28, 0.998, 0.64, 78, 0, 0.2, 225, 0.04, 450],
  [2200, 8, 5, 700, 4, 75, 36, 0.16, 1, 0.76, 70, 0, 0.15, 200, 0.022, 380],
  [2600, 10, 4, 1000, 3, 50, 22, 0.08, 1, 0.86, 62, 0, 0.09, 170, 0.008, 300],
  [2800, 12, 4, 1100, 3, 35, 15, 0, 1, 0.92, 60, 0, 0.05, 150, 0.004, 260],
];

export const ANCHORS = TABLE.map(([elo, ...values]): [number, Level] => [
  elo,
  Object.fromEntries(KEYS.map((key, i) => [key, values[i]])) as Record<keyof Level, number>,
]);

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function levelFor(elo: number): Level {
  const upper = ANCHORS.findIndex(([anchor]) => anchor >= elo);
  if (upper === 0) return { ...ANCHORS[0][1] };
  if (upper < 0) return { ...ANCHORS[ANCHORS.length - 1][1] };
  const [lowElo, low] = ANCHORS[upper - 1];
  const [highElo, high] = ANCHORS[upper];
  const t = (elo - lowElo) / (highElo - lowElo);
  const level = { ...low };
  for (const key of KEYS) {
    const value = lerp(low[key], high[key], t);
    level[key] = WHOLE.has(key) ? Math.round(value) : value;
  }
  if (elo >= 1600) level.donate = 0;
  return level;
}

export function lineScore(line: PvLine): number {
  if (line.mate !== null) return line.mate > 0 ? MATE_SCORE - line.mate * 10 : -MATE_SCORE - line.mate * 10;
  return Math.max(-SCORE_CAP, Math.min(SCORE_CAP, line.cp ?? 0));
}

/** Lines at the most common depth, one per first move, best first. */
export function cleanLines(lines: PvLine[]): PvLine[] {
  const present = lines.filter((line) => line?.pv.length);
  if (!present.length) return [];
  const counts = new Map<number, number>();
  for (const line of present) counts.set(line.depth, (counts.get(line.depth) ?? 0) + 1);
  const depth = [...counts].sort(([a, x], [b, y]) => y - x || b - a)[0][0];
  const seen = new Set<string>();
  return present
    .filter((line) => line.depth === depth && !seen.has(line.pv[0]) && seen.add(line.pv[0]))
    .sort((a, b) => lineScore(b) - lineScore(a));
}

interface Candidate extends Traits {
  uci: string;
  move: Move;
  score: number;
  loss: number;
  mate: number | null;
  /** How far below the best first-glance move this one looks. */
  glanceLoss: number;
  reply?: string;
}

export interface View {
  position: Position;
  candidates: Candidate[];
  glance: Map<string, number>;
  glanceTop: number;
  depth: number;
  scratch: Chess;
  traits: Map<string, Traits>;
  mind?: Mind;
  instinct?: Instinct;
}

/** Give a view the character and memory of one opponent. */
export function withMind(view: View, mind: Mind): View {
  view.mind = mind;
  view.instinct = readInstinct(view.position, mind.persona);
  return view;
}

const skill = (view: View) => (view.mind ? skillOf(view.mind.persona.elo) : 0.5);

/** Human preference for a move, in centipawns. */
function feel(view: View, c: Candidate, level: Level): number {
  if (!view.instinct) return 0;
  // Strong players still have habits, but only among moves of nearly equal value.
  const weight = Math.max(5, level.temperature * lerp(0.75, 0.4, skill(view)));
  return clamp(natural(view.instinct, c.move, c, view.candidates[0].score), -2.5, 2.5) * weight;
}

function traits(view: View, uci: string): Traits {
  let found = view.traits.get(uci);
  if (!found) {
    found = traitsOf(view.position, view.position.legal.get(uci)!, view.scratch);
    view.traits.set(uci, found);
  }
  return found;
}

/** First-glance appeal in centipawns: forcing and natural moves catch the eye. */
const appeal = (move: Move, t: Traits) => Math.min(40, (move.captured ? 25 : 0) + (t.check ? 25 : 0) + (t.threat ? 20 : 0)) + t.bias;

function candidate(view: View, line: PvLine): Candidate {
  const uci = line.pv[0];
  const glance = view.glance.get(uci);
  return {
    ...traits(view, uci),
    uci,
    move: view.position.legal.get(uci)!,
    score: lineScore(line),
    loss: 0,
    mate: line.mate,
    glanceLoss: view.glance.size ? (glance === undefined ? 300 : Math.max(0, view.glanceTop - glance)) : 0,
    reply: line.pv[1],
  };
}

function rank(view: View) {
  view.candidates.sort((a, b) => b.score - a.score);
  for (const c of view.candidates) c.loss = view.candidates[0].score - c.score;
}

export function makeView(position: Position, lines: PvLine[], glance: PvLine[] = []): View {
  const clean = cleanLines(lines).filter((line) => position.legal.has(line.pv[0]));
  const glimpses = new Map(cleanLines(glance).filter((line) => position.legal.has(line.pv[0])).map((line) => [line.pv[0], lineScore(line)]));
  const view: View = {
    position,
    candidates: [],
    glance: glimpses,
    glanceTop: Math.max(...glimpses.values()),
    depth: clean[0]?.depth ?? 0,
    scratch: new Chess(undefined, { skipValidation: true }),
    traits: new Map(),
  };
  view.candidates = clean.map((line) => candidate(view, line));
  for (const [uci, move] of position.legal) {
    if (move.san.endsWith('#') && !view.candidates.some((c) => c.uci === uci)) {
      view.candidates.push(candidate(view, { depth: view.depth, cp: null, mate: 1, pv: [uci] }));
    }
  }
  rank(view);
  // Ignore a first-glance favourite that turns out to be a disaster.
  const doomed = new Set(view.candidates.filter((c) => allowsMate(c) || c.loss >= 800).map((c) => c.uci));
  const rest = [...view.glance].filter(([uci]) => !doomed.has(uci)).map(([, score]) => score);
  if (doomed.size && rest.length && !allowsMate(view.candidates[0])) {
    const shift = view.glanceTop - Math.max(...rest);
    view.glanceTop -= shift;
    for (const c of view.candidates) c.glanceLoss = Math.max(0, c.glanceLoss - shift);
  }
  return view;
}

/** Add deeper scores for extra moves, lined up with the best move they were searched beside. */
export function addLines(view: View, lines: PvLine[]) {
  const clean = cleanLines(lines);
  const best = view.candidates[0];
  const anchor = clean.find((line) => line.pv[0] === best.uci);
  const shift = anchor && anchor.mate === null && best.mate === null ? best.score - lineScore(anchor) : 0;
  for (const line of clean) {
    if (!view.position.legal.has(line.pv[0]) || view.candidates.some((c) => c.uci === line.pv[0])) continue;
    const extra = candidate(view, line);
    if (extra.mate === null) extra.score = Math.min(best.score, extra.score + shift);
    view.candidates.push(extra);
  }
  rank(view);
}

export type Intent =
  | { kind: 'play'; among: string[] }
  | { kind: 'miss'; skip: string[] }
  | { kind: 'mistake' | 'blunder' | 'ordinary' };

const allowsMate = (c: Candidate) => c.mate !== null && c.mate < 0;
const walksIntoMate = (c: Candidate) => c.mate === -1;

const donates = (t: Traits) => t.donated >= 2;

/** Whether a move looks reasonable at first glance. */
function plausible(c: Candidate, level: Level, allowDonation = false) {
  return !c.aimless && (allowDonation || !donates(c)) && c.glanceLoss <= level.slack + appeal(c.move, c);
}

/** Obvious moves near the top, and how likely this level is to play one. */
function obviousMove(view: View, level: Level): { among: string[]; chance: number } | null {
  const { candidates, position } = view;
  const best = candidates[0];
  const mates = candidates.filter((c) => c.mate === 1);
  if (mates.length) return { among: mates.map((c) => c.uci), chance: level.obvious };
  const near = candidates.filter((c) => c.loss <= 40);
  const chance = (spread: number) => 1 - (1 - level.obvious) * spread;
  const spread = (stakes: number) => (stakes >= 5 ? 1 : stakes >= 3 ? 1.3 : stakes >= 2 ? 1.6 : 2.5);
  const last = position.last;
  if (last?.captured) {
    const back = near.filter((c) => c.move.to === last.to && c.move.captured && c.gain >= 0);
    if (back.length) return { among: back.map((c) => c.uci), chance: chance(1.2) };
  }
  const wins = near.filter((c) => c.gain >= 1);
  if (wins.length) {
    const stakes = Math.max(...wins.map((c) => c.gain));
    const rest = candidates.find((c) => c.gain < 1);
    if (!rest || rest.loss >= 60) return { among: wins.map((c) => c.uci), chance: chance(spread(stakes)) };
  }
  const saved = rescues(position, best.move, view.scratch);
  if (saved >= 2) {
    const rescuers = near.filter((c) => rescues(position, c.move, view.scratch) >= saved);
    const rest = candidates.find((c) => !rescuers.includes(c) && rescues(position, c.move, view.scratch) < saved);
    if (rest && rest.loss >= 100) return { among: rescuers.map((c) => c.uci), chance: chance(spread(saved) * 1.3) };
  }
  if (best.move.promotion === 'q' && (candidates[1]?.loss ?? 0) >= 150) return { among: [best.uci], chance: chance(1.3) };
  return null;
}

/** 0 for a quiet position, 1 when the first glance misleads or only one move holds. */
export function sharpness(view: View): number {
  const [best, second] = view.candidates;
  if (!second) return 0;
  const only = clamp((second.loss - 50) / 150, 0, 1);
  const misled = view.candidates.some((c) => c.loss >= 100 && c.glanceLoss <= 60) ? 0.6 : 0;
  const hidden = clamp((best.glanceLoss - 40) / 120, 0, 1);
  const check = view.position.board.isCheck() ? 0.4 : 0;
  return Math.max(only, misled, hidden, check);
}

/** How rattled the opponent is after a sudden setback, 0 to 1. */
function tilt(view: View): number {
  const scores = view.mind?.scores ?? [];
  if (!scores.length) return 0;
  const now = view.candidates[0].score;
  const before = Math.max(...scores.slice(-2));
  return clamp((before - now - 120) / 300, 0, 1);
}

/** 0 with plenty of time, 1 in a time scramble. */
const scramble = (view: View) => clamp(1 - ((view.mind?.clockMs ?? Infinity) - 10_000) / 50_000, 0, 1);

function errorScale(view: View): number {
  const best = view.candidates[0];
  const decided = clamp(1 - (Math.abs(best.score) - 500) / 800, 0.3, 1);
  const opening = lerp(1, 0.5, openingWeight(view.position));
  let mood = 1;
  if (view.mind) {
    // Setbacks and the clock unsettle a player. Habits steady weaker players, so they slip a little more often to match.
    const rattled = 0.4 * (1 - 0.6 * skill(view)) * tilt(view);
    const balance = 1 + 0.15 * clamp(1 - skill(view) / 0.35, 0, 1);
    mood = balance + rattled + 0.5 * scramble(view);
  }
  return (0.7 + 0.9 * sharpness(view)) * decided * opening * mood;
}

/** A safe promotion to a queen is hard to pass up. */
function promotion(view: View, level: Level, random: () => number): Intent | null {
  const best = view.candidates[0];
  if (!view.instinct || best.mate !== null) return null;
  const queens = view.candidates.filter(
    (c) => c.move.promotion === 'q' && c.risk === 0 && !allowsMate(c) && (c.loss <= 60 || (c.score >= 500 && c.loss <= 300)),
  );
  return queens.length && random() < lerp(level.obvious, 1, 0.5) ? { kind: 'play', among: queens.map((c) => c.uci) } : null;
}

export function decide(view: View, level: Level, random: () => number): Intent {
  const [best, second] = view.candidates;
  if (!second) return { kind: 'play', among: [best.uci] };
  const obvious = obviousMove(view, level);
  if (obvious) return random() < obvious.chance ? { kind: 'play', among: obvious.among } : { kind: 'miss', skip: obvious.among };
  if (!allowsMate(best)) {
    const trap = view.candidates.find((c) => walksIntoMate(c) && plausible(c, level));
    if (trap && random() >= level.obvious) return { kind: 'play', among: [trap.uci] };
  }
  if (best.mate !== null && best.mate > 0) {
    const mating = view.candidates.filter((c) => c.mate !== null && c.mate > 0 && c.loss <= 20).map((c) => c.uci);
    const winning = view.candidates.some((c) => c.mate === null && c.score >= 500);
    let chance = 1 - (1 - level.tactic) / 2;
    if (view.instinct && best.mate > 2) {
      // Long mates are hard to see through; a checking one is easier.
      const seen = visibility(view.instinct, best.move, best);
      chance = clamp(chance - (1 - skill(view)) * 0.08 * (best.mate - 2) + (seen - 0.55) * 0.3, 0.1, 1);
    }
    return !winning || random() < chance ? { kind: 'play', among: mating } : { kind: 'miss', skip: mating };
  }
  if (allowsMate(best)) return { kind: 'ordinary' };
  const queen = promotion(view, level, random);
  if (queen) return queen;
  if (second.loss >= Math.max(120, level.maxLoss) && Math.abs(best.score) < 900) {
    // A tactic the first glance already favours is found nearly as often as an obvious move.
    let hidden = clamp(best.glanceLoss / 100, 0, 1);
    if (view.instinct) {
      // Backward, quiet and far-off moves are the ones people overlook.
      const seen = visibility(view.instinct, best.move, best);
      hidden = clamp(hidden + (0.55 - seen) * 0.8, 0, 1);
    }
    const chance = lerp(lerp(level.obvious, level.tactic, hidden), 1, openingWeight(view.position) * 0.3) * (1 - 0.15 * scramble(view));
    return random() < chance ? { kind: 'play', among: [best.uci] } : { kind: 'miss', skip: [best.uci] };
  }
  const scale = errorScale(view);
  const roll = random();
  if (roll < level.blunder * scale) return { kind: 'blunder' };
  if (roll < (level.blunder + level.mistake) * scale) return { kind: 'mistake' };
  return { kind: 'ordinary' };
}

const mistakeMin = (level: Level) => Math.max(level.maxLoss + 1, Math.round(level.mistakeMax * 0.4));

const band = (level: Level, kind: 'mistake' | 'blunder'): [number, number] =>
  kind === 'mistake' ? [mistakeMin(level), level.mistakeMax] : [level.mistakeMax + 1, level.blunderMax];

function errorPool(view: View, level: Level, lo: number, hi: number, allowDonation = false): Candidate[] {
  const best = view.candidates[0];
  return view.candidates.filter(
    (c) =>
      c.loss >= lo &&
      c.loss <= hi &&
      !allowsMate(c) &&
      plausible(c, level, allowDonation) &&
      (best.score < 700 || c.score >= 300),
  );
}

/** The most tempting first-glance moves worth scoring deeper before an error is chosen. */
export function wanted(view: View, level: Level, intent: Intent): string[] {
  if (intent.kind !== 'mistake' && intent.kind !== 'blunder') return [];
  if (errorPool(view, level, ...band(level, intent.kind)).length >= 2) return [];
  const known = new Set(view.candidates.map((c) => c.uci));
  const top = view.glanceTop;
  return [...view.glance]
    .filter(([uci, score]) => !known.has(uci) && top - score <= level.slack + 70)
    .map(([uci, score]) => {
      const t = traits(view, uci);
      const move = view.position.legal.get(uci)!;
      const pull = view.instinct ? 40 * Math.log(lure(view.instinct, move, t, view.scratch)) : 0;
      return { uci, t, look: appeal(move, t) + pull - Math.max(0, top - score) };
    })
    .filter(({ t, look }) => !t.aimless && (level.donate > 0 || !donates(t)) && look >= -level.slack)
    .sort((a, b) => b.look - a.look)
    .slice(0, 6)
    .map(({ uci }) => uci);
}

/** Natural-looking moves the engine left out, which a player would still consider. */
export function considered(view: View, level: Level, intent: Intent): string[] {
  const instinct = view.instinct;
  if (!instinct || intent.kind !== 'ordinary' || !view.glance.size || instinct.persona.elo >= 2000) return [];
  const best = view.candidates[0];
  if (best.mate !== null) return [];
  const known = new Set(view.candidates.map((c) => c.uci));
  const reach = Math.max(40, level.maxLoss);
  const near = [...view.glance].filter(([uci, score]) => !known.has(uci) && view.glanceTop - score <= reach);
  return near
    .sort(([, a], [, b]) => b - a)
    .slice(0, 10)
    .map(([uci, score]) => {
      const t = traits(view, uci);
      const move = view.position.legal.get(uci)!;
      return { uci, t, look: natural(instinct, move, t, best.score) - (view.glanceTop - score) / reach };
    })
    .filter(({ t, look }) => !t.aimless && !donates(t) && look > 0.3)
    .sort((a, b) => b.look - a.look)
    .slice(0, 3)
    .map(({ uci }) => uci);
}

function pick<T>(items: T[], weight: (item: T) => number, random: () => number): T {
  const weights = items.map(weight);
  let roll = random() * weights.reduce((sum, w) => sum + w, 0);
  for (let i = 0; i < items.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return items[i];
  }
  return items[items.length - 1];
}

const tempting = (view: View) => (c: Candidate) =>
  Math.exp((appeal(c.move, c) - c.glanceLoss) / 50) * (view.instinct ? lure(view.instinct, c.move, c, view.scratch) : 1);

function ordinary(view: View, level: Level, random: () => number): Candidate {
  const best = view.candidates[0];
  // Openings are played more by habit, so they vary less.
  const habit = lerp(1, 0.6, openingWeight(view.position));
  const limit = level.maxLoss * habit;
  const temperature = level.temperature * habit * (1 + 0.3 * scramble(view));
  const pool = view.candidates
    .filter((c) => c === best || (c.loss <= limit && !c.aimless && !donates(c) && (!allowsMate(c) || allowsMate(best))))
    .map((c) => ({
      c,
      seen:
        c.score +
        c.bias +
        feel(view, c, level) * habit +
        level.lean * (appeal(c.move, c) - c.bias - Math.min(c.glanceLoss, 150)) +
        (random() - 0.5) * temperature,
    }))
    .sort((a, b) => b.seen - a.seen)
    .slice(0, level.choices);
  const top = pool[0].seen;
  return pick(pool, ({ seen }) => Math.exp((seen - top) / temperature), random).c;
}

function missed(view: View, level: Level, skip: string[], random: () => number): Candidate {
  const best = view.candidates[0];
  const mating = best.mate !== null && best.mate > 1;
  const rest = view.candidates.filter(
    (c) => !skip.includes(c.uci) && !c.aimless && !donates(c) && (!allowsMate(c) || allowsMate(best)) && (!mating || c.score >= 500),
  );
  if (!rest.length) return best;
  const lead = rest[0].score;
  const near = rest.filter((c) => lead - c.score <= level.maxLoss);
  const temptingOnes = near.filter((c) => plausible(c, level));
  return pick((temptingOnes.length ? temptingOnes : near).slice(0, level.choices), tempting(view), random);
}

export function finish(view: View, level: Level, intent: Intent, random: () => number): OpponentMove {
  const best = view.candidates[0];
  let chosen: Candidate;
  switch (intent.kind) {
    case 'play': {
      const among = view.candidates.filter((c) => intent.among.includes(c.uci));
      chosen = pick(among, (c) => Math.exp((c.score + c.bias + feel(view, c, level) - best.score) / level.temperature), random);
      break;
    }
    case 'miss':
      chosen = missed(view, level, intent.skip, random);
      break;
    case 'blunder':
    case 'mistake': {
      const allowDonation = random() < level.donate;
      let pool = errorPool(view, level, ...band(level, intent.kind), allowDonation);
      if (!pool.length && intent.kind === 'blunder') pool = errorPool(view, level, ...band(level, 'mistake'), allowDonation);
      // Otherwise settle for a smaller inaccuracy.
      if (!pool.length) pool = errorPool(view, level, Math.round(level.maxLoss / 2), mistakeMin(level) - 1);
      chosen = pool.length ? pick(pool, tempting(view), random) : ordinary(view, level, random);
      break;
    }
    case 'ordinary':
      chosen = ordinary(view, level, random);
      break;
    default: {
      const never: never = intent;
      throw new Error(`Unknown intent ${never}`);
    }
  }
  if (!view.mind) return { uci: chosen.uci, score: best.score };
  // People queen unless another piece is clearly better.
  if (chosen.move.promotion && chosen.move.promotion !== 'q') {
    const queen = view.candidates.find((c) => c.uci === chosen.uci.slice(0, 4) + 'q');
    if (queen && queen.score >= chosen.score - 50) chosen = queen;
  }
  const { position } = view;
  const recapture = Boolean(position.last?.captured && chosen.move.captured && chosen.move.to === position.last.to);
  const reflex =
    view.candidates.length === 1 ||
    recapture ||
    chosen.mate === 1 ||
    (intent.kind === 'play' && chosen.gain >= 2) ||
    (position.board.isCheck() && position.legal.size <= 3);
  return {
    uci: chosen.uci,
    score: best.score,
    kind: intent.kind,
    sharpness: sharpness(view),
    reflex,
    reply: chosen.reply,
    pressured: position.board.isCheck() || position.hanging.size > 0,
  };
}

/** Choose a move from already searched lines. */
export function selectMove(view: View, level: Level, random: () => number): OpponentMove | null {
  if (!view.candidates.length) return null;
  return finish(view, level, decide(view, level, random), random);
}

export async function chooseMove(
  engine: Engine,
  moves: string[],
  elo: number,
  clockMs = Infinity,
  random: () => number = Math.random,
  mind: Mind = newMind(personaFor(elo, `${Math.floor(random() * 1e9)}`)),
): Promise<OpponentMove | null> {
  const level = levelFor(elo);
  const position = readPosition(moves);
  if (!position.legal.size) return null;
  mind.clockMs = clockMs;
  const started = Date.now();
  const budget = Math.min(level.time, Math.max(40, clockMs / 25));
  const left = () => Math.max(20, budget - (Date.now() - started));
  const multiPv = Math.min(position.legal.size, budget < level.time / 2 ? Math.min(4, level.multiPv) : level.multiPv);

  const glance =
    position.legal.size > 1
      ? await engine.search({
          moves,
          limit: { depth: elo >= 1800 && budget >= 200 ? 2 : 1, movetime: Math.min(40, budget / 4) },
          multiPv: Math.min(position.legal.size, 40),
          consistent: true,
        })
      : null;
  if (glance?.stopped) return glance.best ? { uci: glance.best, score: glance.lines[0] ? lineScore(glance.lines[0]) : 0 } : null;

  const deep = await engine.search({ moves, limit: { depth: level.depth, movetime: left() * 0.85 }, multiPv, consistent: true });
  const view = makeView(position, deep.lines, glance?.lines);
  if (!view.candidates.length) return deep.best ? { uci: deep.best, score: 0 } : null;
  withMind(view, mind);
  let intent = decide(view, level, random);
  let extra = deep.stopped ? [] : wanted(view, level, intent);
  if (!extra.length && !deep.stopped && left() > budget * 0.3) extra = considered(view, level, intent);
  if (!deep.stopped) {
    for (const [uci, move] of position.legal) {
      const habit = move.promotion === 'q' || (move.san.startsWith('O') && intent.kind === 'ordinary');
      if (habit && !extra.includes(uci) && !view.candidates.some((c) => c.uci === uci)) extra = [...extra, uci];
    }
  }
  const top = view.candidates[0];
  if (!deep.stopped && top.move.promotion && top.move.promotion !== 'q') {
    const queen = top.uci.slice(0, 4) + 'q';
    if (!view.candidates.some((c) => c.uci === queen)) extra = [...extra, queen];
  }
  if (extra.length) {
    const searchmoves = [view.candidates[0].uci, ...extra];
    const more = await engine.search({
      moves,
      limit: { depth: view.depth, movetime: Math.max(left(), Math.min(50, budget / 4)) },
      multiPv: searchmoves.length,
      searchmoves,
      consistent: true,
    });
    if (more.lines[0]?.depth >= Math.min(view.depth, 3)) addLines(view, more.lines);
    if (intent.kind !== 'play' && intent.kind !== 'miss') intent = promotion(view, level, random) ?? intent;
  }
  const choice = finish(view, level, intent, random);
  mind.scores.push(choice.score);
  mind.expected = choice.reply ?? null;
  return choice;
}
