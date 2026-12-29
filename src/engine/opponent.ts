import type { Engine, PvLine } from './engine.ts';

/** Stockfish cannot limit itself below this rating. */
export const NATIVE_MIN_ELO = 1320;
const MATE_SCORE = 2000;
const SCORE_CAP = 1500;

export interface OpponentMove {
  uci: string;
  /** Centipawns from the opponent's side, from the search that chose the move. */
  score: number;
}

export interface HumanErrorModel {
  depth: number;
  /** Softmax temperature in centipawns for an ordinary move. */
  temperature: number;
  /** Chance of a careless move, and how careless it is. */
  lapseRate: number;
  lapseTemperature: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** `skill` runs from 0 (absolute beginner) to 1 (a solid club player). */
export function errorModel(skill: number): HumanErrorModel {
  return {
    depth: Math.round(lerp(1, 4, skill)),
    temperature: lerp(170, 45, skill),
    lapseRate: lerp(0.5, 0.12, skill),
    lapseTemperature: lerp(500, 220, skill),
  };
}

/** Measured with scripts/calibrate.ts, anchored on Stockfish's own 1320 level. */
const MEASURED: [elo: number, skill: number][] = [
  [370, 0],
  [595, 0.2],
  [726, 0.4],
  [972, 0.6],
  [1230, 0.8],
  [1666, 1],
];

export function skillForElo(elo: number): number {
  const upper = MEASURED.findIndex(([measured]) => measured >= elo);
  if (upper === 0) return 0;
  if (upper < 0) return 1;
  const [lowElo, lowSkill] = MEASURED[upper - 1];
  const [highElo, highSkill] = MEASURED[upper];
  return lerp(lowSkill, highSkill, (elo - lowElo) / (highElo - lowElo));
}

export function lineScore(line: PvLine): number {
  if (line.mate !== null) return line.mate > 0 ? MATE_SCORE - line.mate * 10 : -MATE_SCORE - line.mate * 10;
  return Math.max(-SCORE_CAP, Math.min(SCORE_CAP, line.cp ?? 0));
}

export function sampleMove(lines: PvLine[], model: HumanErrorModel, random: () => number): OpponentMove | null {
  const options = lines.filter((line) => line?.pv.length).map((line) => ({ uci: line.pv[0], score: lineScore(line) }));
  if (!options.length) return null;
  const top = Math.max(...options.map((option) => option.score));
  const temperature = random() < model.lapseRate ? model.lapseTemperature : model.temperature;
  const weights = options.map((option) => Math.exp((option.score - top) / temperature));
  let pick = random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (let i = 0; i < options.length; i++) {
    pick -= weights[i];
    if (pick <= 0) return options[i];
  }
  return options[0];
}

/** Longer thinking only where it buys strength; low levels answer almost at once. */
export function moveTime(elo: number): number {
  return Math.round(lerp(40, 1100, Math.min(1, Math.max(0, (elo - NATIVE_MIN_ELO) / 1300))));
}

export async function chooseMove(
  engine: Engine,
  moves: string[],
  elo: number,
  clockMs = Infinity,
  random: () => number = Math.random,
): Promise<OpponentMove | null> {
  if (elo < NATIVE_MIN_ELO) {
    const model = errorModel(skillForElo(elo));
    const { lines } = await engine.search({ moves, limit: { depth: model.depth }, multiPv: 256 });
    return sampleMove(lines, model, random);
  }
  const movetime = Math.min(moveTime(elo), Math.max(40, clockMs / 25));
  const { best, lines } = await engine.search({ moves, limit: { movetime }, elo });
  if (!best) return null;
  return { uci: best, score: lines[0] ? lineScore(lines[0]) : 0 };
}
