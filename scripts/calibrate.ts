/**
 * Measures the below-1320 opponent levels by playing them against each other and
 * against Stockfish's own UCI_Elo 1320. Usage: npm run calibrate -- [games per pair]
 */
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import { Engine, type Transport } from '../src/engine/engine.ts';
import { chooseMove, errorModel, NATIVE_MIN_ELO, sampleMove } from '../src/engine/opponent.ts';

// The engine is CommonJS, so run a copy outside this package's "type": "module".
const engineDir = mkdtempSync(join(tmpdir(), 'chess-engine-'));
cpSync(fileURLToPath(new URL('../public/assets/engine', import.meta.url)), engineDir, { recursive: true });
const enginePath = join(engineDir, 'stockfish-19-lite-single.js');

function processTransport(): Transport {
  const child = spawn(process.execPath, [enginePath], { stdio: ['pipe', 'pipe', 'ignore'] });
  let buffer = '';
  let handler: (line: string) => void = () => {};
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    const parts = buffer.split('\n');
    buffer = parts.pop() ?? '';
    for (const part of parts) handler(part.trim());
  });
  return {
    post: (command) => void child.stdin.write(`${command}\n`),
    onLine: (next) => void (handler = next),
    onError: (next) => void child.on('error', next),
    terminate: () => void child.kill(),
  };
}

type Player = { name: string; move(engine: Engine, moves: string[]): Promise<string | undefined> };

const sampled = (skill: number): Player => ({
  name: `skill ${skill.toFixed(2)}`,
  async move(engine, moves) {
    const model = errorModel(skill);
    const { lines } = await engine.search({ moves, limit: { depth: model.depth }, multiPv: 256 });
    return sampleMove(lines, model, Math.random)?.uci;
  },
});

const rated = (elo: number): Player => ({
  name: `elo ${elo}`,
  move: async (engine, moves) => (await chooseMove(engine, moves, elo))?.uci,
});

/** Returns White's score. Games past 200 plies count as drawn. */
async function play(engine: Engine, white: Player, black: Player): Promise<number> {
  const chess = new Chess();
  const moves: string[] = [];
  while (!chess.isGameOver() && moves.length < 200) {
    const uci = await (chess.turn() === 'w' ? white : black).move(engine, moves);
    if (!uci) break;
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    moves.push(uci);
  }
  if (!chess.isCheckmate()) return 0.5;
  return chess.turn() === 'b' ? 1 : 0;
}

async function match(engines: Engine[], a: Player, b: Player, games: number) {
  let score = 0;
  let next = 0;
  await Promise.all(
    engines.map(async (engine) => {
      while (next < games) {
        const game = next++;
        // Await first: `score += await …` would drop results from parallel games.
        const result = game % 2 ? 1 - (await play(engine, b, a)) : await play(engine, a, b);
        score += result;
      }
    }),
  );
  const rate = Math.min(1 - 0.5 / games, Math.max(0.5 / games, score / games));
  const diff = 400 * Math.log10(rate / (1 - rate));
  console.log(`${a.name} vs ${b.name}: ${score}/${games} (${diff >= 0 ? '+' : ''}${diff.toFixed(0)} Elo)`);
  return diff;
}

const games = Number(process.argv[2] ?? 60);
const engines = Array.from({ length: Math.max(1, availableParallelism() - 1) }, () => new Engine(processTransport));

if (process.argv[3] === 'levels') {
  const levels = [600, 800, 1000, 1200, NATIVE_MIN_ELO, 1500].map(rated);
  for (let i = 1; i < levels.length; i++) await match(engines, levels[i], levels[i - 1], games);
} else {
  const skills = [0, 0.2, 0.4, 0.6, 0.8, 1];
  let elo = NATIVE_MIN_ELO - (await match(engines, rated(NATIVE_MIN_ELO), sampled(1), games));
  console.log(`  => skill 1.00 is about ${elo.toFixed(0)}`);
  for (let i = skills.length - 1; i > 0; i--) {
    elo -= await match(engines, sampled(skills[i]), sampled(skills[i - 1]), games);
    console.log(`  => skill ${skills[i - 1].toFixed(2)} is about ${elo.toFixed(0)}`);
  }
}
for (const engine of engines) engine.dispose();
process.exit(0);
