import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chess } from 'chess.js';
import type { PvLine } from '../src/engine/engine.ts';
import { readPosition } from '../src/engine/glance.ts';
import { BOOK_LINES, bookDepth, bookMove } from '../src/engine/openings.ts';
import { acceptsDraw, resigns, thinkTime, type Moment } from '../src/engine/conduct.ts';
import { ANCHORS, cleanLines, finish, levelFor, makeView, newMind, selectMove, withMind, type Level, type View } from '../src/engine/opponent.ts';
import { personaFor, type Persona } from '../src/engine/persona.ts';
import { toUci } from '../src/lib/chess.ts';

function seeded(seed = 1) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Builds a view from SAN moves and [san, cp] pairs. A string score like '#1' is a mate. */
function viewOf(game: string, deep: [string, number | string][], glance: [string, number][] = [], fen?: string): View {
  const chess = new Chess(fen);
  const moves = game ? game.split(' ').map((san) => toUci(chess.move(san))) : [];
  const line = (depth: number) => ([san, score]: [string, number | string]): PvLine => {
    const uci = toUci(new Chess(chess.fen()).move(san));
    const mate = typeof score === 'string' ? Number(score.slice(1)) : null;
    return { depth, cp: mate === null ? (score as number) : null, mate, pv: [uci] };
  };
  return makeView(readPosition(moves, fen), deep.map(line(6)), glance.map(line(1)));
}

function tally(view: View, level: Level, n = 2000) {
  const random = seeded(7);
  const counts = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const { uci } = selectMove(view, level, random)!;
    const san = view.position.legal.get(uci)!.san;
    counts.set(san, (counts.get(san) ?? 0) + 1);
  }
  return (san: string) => (counts.get(san) ?? 0) / n;
}

const MIDDLEGAME = 'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 14';

test('parameters get stronger as rating rises', () => {
  let previous = levelFor(600);
  for (let elo = 650; elo <= 2800; elo += 50) {
    const level = levelFor(elo);
    for (const key of ['depth', 'time', 'obvious', 'tactic'] as const) assert.ok(level[key] >= previous[key], `${key} at ${elo}`);
    for (const key of ['choices', 'maxLoss', 'temperature', 'lean', 'slack', 'donate', 'mistake', 'mistakeMax', 'blunder', 'blunderMax'] as const) {
      assert.ok(level[key] <= previous[key], `${key} at ${elo}`);
    }
    previous = level;
  }
  assert.equal(ANCHORS[0][0], 600);
  assert.equal(ANCHORS.at(-1)![0], 2800);
  assert.ok(levelFor(600).depth < levelFor(1200).depth && levelFor(1200).depth < levelFor(2800).depth);
  assert.equal(levelFor(1600).donate, 0);
});

test('stale and duplicate lines are dropped', () => {
  const line = (depth: number, uci: string, cp: number): PvLine => ({ depth, cp, mate: null, pv: [uci] });
  const lines = cleanLines([line(6, 'e2e4', 30), line(7, 'd2d4', 40), line(6, 'e2e4', 20), line(6, 'g1f3', 10)]);
  assert.deepEqual(lines.map((l) => l.pv[0]), ['e2e4', 'g1f3']);
});

test('a free queen and mate in one are taken at a rating-scaled rate', () => {
  const queen = viewOf('e4 e5 Nf3 Nc6 d4 Qh4', [['Nxh4', 900], ['Nc3', 20], ['Bd3', 10], ['c3', 0]]);
  const mate = viewOf('e4 e5 Bc4 Nc6 Qh5 Nf6', [['Qxf7#', '#1'], ['Qf3', 0], ['Qe2', -10]]);
  for (const [view, san] of [[queen, 'Nxh4'], [mate, 'Qxf7#']] as const) {
    const low = tally(view, levelFor(600))(san);
    const mid = tally(view, levelFor(1200))(san);
    assert.ok(low > 0.78 && low < 0.92, `${san} at 600: ${low}`);
    assert.ok(mid > 0.94 && mid < 0.99, `${san} at 1200: ${mid}`);
    assert.equal(tally(view, levelFor(2200))(san), 1);
  }
});

test('recaptures and rescues of hanging pieces are usually played', () => {
  const recapture = viewOf('e4 e5 Nf3 Nc6 Bb5 a6 Bxc6', [['dxc6', 0], ['bxc6', -30], ['Nf6', -300], ['Bc5', -320]]);
  assert.ok(tally(recapture, levelFor(1200))('dxc6') + tally(recapture, levelFor(1200))('bxc6') > 0.93);
  const rescue = viewOf('', [['Nc2', 0], ['Nc4', -10], ['a3', -300], ['h3', -310]], [], '4k3/8/8/8/3p4/4N3/P6P/4K3 w - - 0 30');
  const rate = tally(rescue, levelFor(1200));
  assert.ok(rate('Nc2') + rate('Nc4') > 0.9);
});

test('ordinary moves stay within the loss bound', () => {
  const view = viewOf('', [['Re1', 30], ['Ne5', 20], ['Qe2', 10], ['a3', 0], ['h3', -10], ['g4', -150], ['Bxh7+', -400]], [], MIDDLEGAME);
  const level = levelFor(1200);
  const random = seeded(3);
  const seen = new Set<string>();
  for (let i = 0; i < 500; i++) {
    const { uci, score } = finish(view, level, { kind: 'ordinary' }, random);
    assert.equal(score, 30);
    assert.ok(view.candidates.find((c) => c.uci === uci)!.loss <= level.maxLoss);
    seen.add(uci);
  }
  assert.ok(seen.size > 1 && seen.size <= level.choices);
});

test('mistakes come from moves that look plausible at first glance', () => {
  const view = viewOf(
    '',
    [['Re1', 30], ['Ne5', 20], ['Qe2', 10], ['b4', -200], ['g4', -210], ['Ng5', -400], ['Bxh7+', -420]],
    [['Bxh7+', 50], ['b4', 40], ['Re1', 30], ['Ng5', 20], ['Ne5', 10], ['Qe2', 0], ['g4', -400]],
    MIDDLEGAME,
  );
  const level = levelFor(1200);
  const random = seeded(5);
  const san = (kind: 'mistake' | 'blunder') => view.position.legal.get(finish(view, level, { kind }, random).uci)!.san;
  const mistakes = Array.from({ length: 200 }, () => san('mistake'));
  const blunders = Array.from({ length: 200 }, () => san('blunder'));
  assert.ok(mistakes.every((move) => move === 'b4'));
  assert.ok(blunders.filter((move) => move === 'Ng5').length > 190);
  const strong = levelFor(1800);
  for (let i = 0; i < 200; i++) assert.notEqual(view.position.legal.get(finish(view, strong, { kind: 'blunder' }, random).uci)!.san, 'Bxh7+');
});

test('a tactic the first glance already favours is rarely missed', () => {
  const deep: [string, number][] = [['Ne5', 300], ['Re1', 0], ['Qe2', -10]];
  const seen = viewOf('', deep, [['Ne5', 200], ['Re1', 20], ['Qe2', 10]], MIDDLEGAME);
  const hidden = viewOf('', deep, [['Re1', 30], ['Qe2', 20], ['Ne5', -120]], MIDDLEGAME);
  const level = levelFor(1200);
  assert.ok(tally(seen, level)('Ne5') > 0.94);
  assert.ok(tally(hidden, level)('Ne5') < 0.6);
});

test('opening principles favour castling over rook shuffles', () => {
  const view = viewOf('e4 e5 Nf3 Nc6 Bc4 Bc5', [['Rf1', 30], ['O-O', 20], ['a4', 20], ['c3', 10]]);
  const rate = tally(view, levelFor(1200));
  assert.ok(rate('O-O') > rate('Rf1'));
  assert.ok(rate('O-O') > rate('a4'));
});

test('the opening book grows with rating', () => {
  assert.equal(bookDepth(600), 4);
  assert.ok(bookDepth(1200) >= 8 && bookDepth(1200) <= 10);
  assert.ok(bookDepth(2800) > bookDepth(1600));
  assert.equal(bookMove(['e4', 'e5', 'Nf3', 'Nc6'], 600), null);
  assert.ok(bookMove(['e4', 'e5', 'Nf3', 'Nc6'], 1200, seeded()));
});

test('every book line is legal', () => {
  for (const line of BOOK_LINES) {
    const chess = new Chess();
    for (const move of line) assert.equal(chess.move(move).san, move);
  }
});

test('beginners and masters favour different openings', () => {
  const share = (elo: number, pre: string[], san: string) => {
    const random = seeded(2);
    let hits = 0;
    for (let i = 0; i < 1000; i++) if (bookMove(pre, elo, random, personaFor(elo, `${i}`)) === san) hits++;
    return hits / 1000;
  };
  assert.ok(share(600, [], 'e4') > share(2600, [], 'e4'));
  assert.ok(share(2600, ['e4'], 'c5') > 2 * share(600, ['e4'], 'c5'));
  assert.equal(share(1400, ['e4', 'e5'], 'Qh5'), 0);
});

test('an opponent keeps its character and its style shows in its moves', () => {
  assert.deepEqual(personaFor(1400, 'abc'), personaFor(1400, 'abc'));
  const deep: [string, number][] = [['Re1', 30], ['Ne5', 25], ['Qe2', 20], ['a3', 15], ['h3', 10], ['g4', 5]];
  const rate = (persona: Persona) => tally(withMind(viewOf('', deep, [], MIDDLEGAME), newMind(persona)), levelFor(1400));
  const base = personaFor(1400, 'x');
  const attacker = rate({ ...base, aggression: 1, trading: -0.5 });
  const solid = rate({ ...base, aggression: -1, trading: 0.3 });
  assert.ok(attacker('g4') + attacker('Ne5') > solid('g4') + solid('Ne5'));
});

test('moves with a character stay within the ordinary loss bound', () => {
  const view = withMind(
    viewOf('', [['Re1', 30], ['Ne5', 20], ['Qe2', 10], ['a3', 0], ['h3', -10], ['g4', -150]], [], MIDDLEGAME),
    newMind(personaFor(1200, 'bound')),
  );
  const level = levelFor(1200);
  const random = seeded(3);
  for (let i = 0; i < 300; i++) {
    const { uci } = finish(view, level, { kind: 'ordinary' }, random);
    assert.ok(view.candidates.find((c) => c.uci === uci)!.loss <= level.maxLoss);
  }
});

test('thinking time follows the position', () => {
  const persona = personaFor(1400, 'time');
  const mean = (patch: Partial<Moment>) => {
    const random = seeded(4);
    let total = 0;
    for (let i = 0; i < 400; i++) {
      total += thinkTime(
        { persona, ply: 30, book: false, leftBook: false, choice: { uci: 'e2e4', score: 0, sharpness: 0.2 }, before: 0, expected: null, clockMs: 500_000, rivalPace: null, ...patch },
        random,
      );
    }
    return total / 400;
  };
  const calm = mean({});
  assert.ok(mean({ book: true, choice: null }) < calm);
  assert.ok(mean({ choice: { uci: 'e2e4', score: 0, reflex: true } }) < calm);
  assert.ok(mean({ choice: { uci: 'e2e4', score: 0, sharpness: 1 } }) > 1.5 * calm);
  assert.ok(mean({ clockMs: 20_000 }) < calm / 2);
});

test('stronger opponents resign sooner and draws depend on the position', () => {
  const rate = (elo: number, score: number, lead: number) => {
    const random = seeded(8);
    let hits = 0;
    for (let i = 0; i < 500; i++) if (resigns(personaFor(elo, `${i}`), Array(10).fill(score), lead, 60, 300_000, 300_000, random)) hits++;
    return hits / 500;
  };
  assert.ok(rate(2400, -800, -6) > 0.1);
  assert.equal(rate(800, -800, -5), 0);
  assert.ok(rate(800, -1200, -12) > 0);
  assert.equal(rate(2400, 0, 0), 0);
  const state = { persona: personaFor(1600, 'draw'), ply: 70, material: 20, clockMs: 300_000, rivalClockMs: 300_000 };
  assert.ok(acceptsDraw({ ...state, score: -300 }));
  assert.ok(!acceptsDraw({ ...state, score: 300 }));
  assert.ok(!acceptsDraw({ ...state, score: -300, ply: 10 }));
});
