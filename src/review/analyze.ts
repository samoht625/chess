import type { Engine } from '../engine/engine.ts';
import { opponentSeed, personaFor } from '../engine/persona.ts';
import { playLine, START_FEN, turnOf } from '../lib/chess.ts';
import { type GameRecord, type Moment, type Review, REVIEW_VERSION, type Score } from '../lib/types.ts';
import { explain } from './explain.ts';
import { finalScore, tagForLoss, userScore, winPercent } from './score.ts';

const SCAN_BUDGET_MS = 4200;
const DEEP_MS = 260;
export const DEEP_CANDIDATES = 7;
const REPEAT_WEIGHT = 0.35;

type GameInput = Pick<GameRecord, 'color' | 'moves'> & Partial<Pick<GameRecord, 'id' | 'elo' | 'opponent'>>;

interface Evaluation {
  score: Score;
  pv: string[];
}

/** The share of the progress value at which every position has been read. */
export const scanShare = (plies: number) => (plies + 1) / (plies + 1 + DEEP_CANDIDATES * 4);

/** The name the review calls the opponent. */
export const opponentName = (game: Pick<GameRecord, 'id' | 'elo' | 'opponent'>) =>
  game.opponent ? personaFor(game.elo, opponentSeed(game)).name : 'Stockfish';

/** The three costliest moments, favouring a new lesson over repeating one already chosen. */
function pickVaried(pool: { impact: number; moment: Moment }[]): Moment[] {
  const left = [...pool];
  const chosen: Moment[] = [];
  while (left.length && chosen.length < 3) {
    const weight = ({ impact, moment }: (typeof left)[number]) =>
      impact * (chosen.some(({ pattern }) => pattern === moment.pattern) ? REPEAT_WEIGHT : 1);
    const best = left.reduce((a, b) => (weight(b) > weight(a) ? b : a));
    left.splice(left.indexOf(best), 1);
    chosen.push(best.moment);
  }
  return chosen;
}

export async function analyzeGame(
  game: GameInput,
  engines: Engine[],
  onProgress: (fraction: number) => void,
  isCancelled: () => boolean,
): Promise<Review | null> {
  const { color, moves } = game;
  const opponent = game.id === undefined ? undefined : opponentName({ id: game.id, elo: game.elo ?? 0, opponent: game.opponent });
  const ucis = moves.map((move) => move.uci);
  const fens = [START_FEN, ...moves.map((move) => move.fen)];
  const evaluations: Evaluation[] = [];

  const evaluate = async (engine: Engine, index: number, movetime: number) => {
    const fen = fens[index];
    const known = finalScore(fen, color);
    if (known) {
      evaluations[index] = { score: known, pv: [] };
      return;
    }
    const { lines } = await engine.search({ moves: ucis.slice(0, index), limit: { movetime } });
    evaluations[index] = { score: userScore(lines[0], fen, color), pv: lines[0]?.pv ?? [] };
  };

  let done = 0;
  const expected = fens.length + DEEP_CANDIDATES * 4;
  const runAll = async (indices: number[], movetime: number, weight: number) => {
    let next = 0;
    await Promise.all(
      engines.map(async (engine) => {
        while (next < indices.length && !isCancelled()) {
          await evaluate(engine, indices[next++], movetime);
          done += weight;
          onProgress(Math.min(0.99, done / expected));
        }
      }),
    );
  };

  await runAll(
    fens.map((_, index) => index),
    Math.min(110, Math.max(35, (SCAN_BUDGET_MS * engines.length) / fens.length)),
    1,
  );
  if (isCancelled()) return null;

  const userPlies = moves.flatMap((_, ply) => (turnOf(fens[ply]) === color ? [ply] : []));
  const drop = (ply: number) =>
    evaluations[ply].pv[0] === ucis[ply]
      ? 0
      : Math.max(0, winPercent(evaluations[ply].score) - winPercent(evaluations[ply + 1].score));

  /** Win-chance drop, plus a bonus for short mates he missed while still winning. */
  const impact = (ply: number) => {
    const { score, pv } = evaluations[ply];
    if (!pv.length || pv[0] === ucis[ply]) return -1;
    const after = evaluations[ply + 1].score;
    const missedMate = score.mate !== null && score.mate > 0 && score.mate <= 4 && !(after.mate !== null && after.mate > 0);
    return drop(ply) + (missedMate ? 8 : 0);
  };
  const ranked = () => [...userPlies].sort((a, b) => impact(b) - impact(a));

  const candidates = ranked().slice(0, DEEP_CANDIDATES);
  const deep = [...new Set(candidates.flatMap((ply) => [ply, ply + 1]))].sort((a, b) => a - b);
  await runAll(deep, DEEP_MS, 2);
  if (isCancelled()) return null;

  const confirmed = candidates.filter((ply) => impact(ply) >= 0).sort((a, b) => impact(b) - impact(a));
  const spares = ranked().filter((ply) => impact(ply) >= 0 && !confirmed.includes(ply));
  const pool = [...confirmed, ...spares].slice(0, DEEP_CANDIDATES).map((ply) => ({
    impact: impact(ply),
    moment: explain({
      color,
      moves,
      ply,
      fen: fens[ply],
      before: evaluations[ply].score,
      after: evaluations[ply + 1].score,
      drop: drop(ply),
      bestLine: evaluations[ply].pv,
      replyLine: evaluations[ply + 1].pv,
      opponent,
    }),
  }));
  const moments = pickVaried(pool).sort((a, b) => a.ply - b.ply);

  const accuracies = userPlies.map((ply) => Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * drop(ply)) - 3.1669)));
  const preferred: Record<number, string> = {};
  for (const ply of userPlies) {
    const choice = evaluations[ply].pv[0];
    if (!choice || choice === ucis[ply] || !tagForLoss(drop(ply))) continue;
    const [step] = playLine(fens[ply], [choice]);
    if (step) preferred[ply] = step.san;
  }
  onProgress(1);
  return {
    version: REVIEW_VERSION,
    moments,
    scores: evaluations.map(({ score }) => score),
    accuracy: accuracies.length ? Math.round(accuracies.reduce((a, b) => a + b, 0) / accuracies.length) : 0,
    preferred,
  };
}
