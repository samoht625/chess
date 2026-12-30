/**
 * Measures the opponent levels by playing them against each other.
 *   npm run calibrate -- [games]                 neighbouring levels
 *   npm run calibrate -- [games] stockfish       levels against Stockfish's UCI_Elo
 *   npm run calibrate -- [games] 1400 1200       one pairing
 *   npm run calibrate -- [games] 1400 sf1400     one pairing against UCI_Elo
 */
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import { Engine, type Transport } from '../src/engine/engine.ts';
import { bookMove } from '../src/engine/openings.ts';
import { ANCHORS, chooseMove, newMind, type Mind } from '../src/engine/opponent.ts';
import { personaFor } from '../src/engine/persona.ts';
import { toUci } from '../src/lib/chess.ts';

/** Stockfish cannot limit itself below this rating. */
const STOCKFISH_MIN_ELO = 1320;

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

type Player = { name: string; elo: number; move(engine: Engine, moves: string[], mind: Mind): Promise<string | undefined> };

const rated = (elo: number): Player => ({
  name: `elo ${elo}`,
  elo,
  move: async (engine, moves, mind) => (await chooseMove(engine, moves, elo, Infinity, Math.random, mind))?.uci,
});

/** The old UCI_Elo opponent, with its old time budget. */
const stockfish = (elo: number): Player => {
  const limit = Math.max(STOCKFISH_MIN_ELO, elo);
  const movetime = Math.round(40 + 1060 * Math.min(1, (limit - STOCKFISH_MIN_ELO) / 1300));
  return {
    name: `stockfish ${limit}`,
    elo: limit,
    move: async (engine, moves) => (await engine.search({ moves, limit: { movetime }, elo: limit })).best ?? undefined,
  };
};

const player = (spec: string) => (spec.startsWith('sf') ? stockfish(Number(spec.slice(2))) : rated(Number(spec)));

/** Returns White's score. Games past 200 plies count as drawn. */
async function play(engine: Engine, white: Player, black: Player): Promise<number> {
  engine.newGame();
  const chess = new Chess();
  const moves: string[] = [];
  const minds = { w: newMind(personaFor(white.elo, `${Math.random()}`)), b: newMind(personaFor(black.elo, `${Math.random()}`)) };
  while (!chess.isGameOver() && moves.length < 200) {
    const side = chess.turn() === 'w' ? white : black;
    const mind = minds[chess.turn()];
    const book = bookMove(chess.history(), side.elo, Math.random, mind.persona);
    const uci = book ? toUci(new Chess(chess.fen()).move(book)) : await side.move(engine, moves, mind);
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

const [mode, rival] = process.argv.slice(3);
if (mode === 'stockfish') {
  for (const elo of [1400, 1800, 2200]) await match(engines, rated(elo), stockfish(elo), games);
} else if (mode && rival) {
  await match(engines, player(mode), player(rival), games);
} else {
  const levels = ANCHORS.map(([elo]) => rated(elo));
  for (let i = 1; i < levels.length; i++) await match(engines, levels[i], levels[i - 1], games);
}
for (const engine of engines) engine.dispose();
process.exit(0);
