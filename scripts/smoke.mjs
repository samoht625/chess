/**
 * Plays real games against the production build in headless Chrome.
 * Usage: npm run build && npm run smoke   (CHROME and OUT override the paths)
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { Chess } from 'chess.js';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { checkLayout, driver, layoutTour, openPage, otherMove, sampleSeed } from './review-flows.mjs';

const OUT = process.env.OUT ?? 'smoke-output';
const CHROME = process.env.CHROME ?? '/usr/local/bin/google-chrome';
const POINTER = '/exec-daemon/cursor-pointer.js';
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const DESKTOP = { width: 1440, height: 900 };
const DUO_OPEN = { width: 951, height: 669 };
const DUO_CLOSED = { width: 466, height: 678 };
const DUO_PORTRAIT = { width: 669, height: 951 };

mkdirSync(OUT, { recursive: true });
const server = await preview({ preview: { port: 4199 } });
const url = 'http://localhost:4199/';
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const problems = [];

async function open(viewport, seed, options = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, ...options });
  if (options.recordVideo && existsSync(POINTER)) await context.addInitScript({ path: POINTER });
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  await page.addInitScript((value) => {
    if (value && !localStorage.getItem('chess.v1')) localStorage.setItem('chess.v1', JSON.stringify(value));
  }, seed);
  await page.goto(url);
  return page;
}

const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('chess.v1') ?? '{}'));

async function point(page, square, flipped) {
  const box = await page.locator('.board').boundingBox();
  let x = square.charCodeAt(0) - 97;
  let y = 8 - Number(square[1]);
  if (flipped) [x, y] = [7 - x, 7 - y];
  return [box.x + ((x + 0.5) * box.width) / 8, box.y + ((y + 0.5) * box.height) / 8];
}

/** A careless club player: grabs material, looks one reply ahead, and sometimes does not look at all. */
function pick(chess) {
  const moves = chess.moves({ verbose: true });
  if (Math.random() < 0.12) return moves[Math.floor(Math.random() * moves.length)];
  const scored = moves.map((move) => {
    chess.move(move);
    const reply = chess.isCheckmate() ? -99 : Math.max(0, ...chess.moves({ verbose: true }).map((r) => VALUE[r.captured] ?? 0));
    chess.undo();
    const centre = 'cdef'.includes(move.to[0]) && '3456'.includes(move.to[1]) ? 0.4 : 0;
    const develop = 'nb'.includes(move.piece) && '18'.includes(move.from[1]) ? 0.5 : 0;
    return {
      move,
      score: (VALUE[move.captured] ?? 0) - reply + centre + develop + (move.san.startsWith('O') ? 1 : 0) + Math.random() * 0.4,
    };
  });
  return scored.sort((a, b) => b.score - a.score)[0].move;
}

async function playGame(page, { maxMoves, drag }) {
  for (let played = 0; ; played++) {
    await page.waitForSelector('.game[data-turn=user], .game[data-turn=over]', { timeout: 30_000 });
    if (await page.locator('.game[data-turn=over]').count()) return 'finished';
    if (played >= maxMoves) return 'stopped';
    const { active } = await saved(page);
    const chess = new Chess();
    for (const { san } of active.moves) chess.move(san);
    const move = pick(chess);
    const from = await point(page, move.from, active.color === 'b');
    const to = await point(page, move.to, active.color === 'b');
    if (drag && played % 2) {
      await page.mouse.move(...from);
      await page.mouse.down();
      await page.mouse.move(...to, { steps: 8 });
      await page.mouse.up();
    } else {
      await page.mouse.click(...from);
      await page.mouse.click(...to);
    }
    if (move.promotion) await page.getByRole('button', { name: 'Promote to queen' }).click();
    await page.waitForFunction(
      (n) => (JSON.parse(localStorage.getItem('chess.v1')).active?.moves.length ?? 999) > n,
      active.moves.length,
    );
  }
}

async function assertFits(page, label) {
  const result = await page.evaluate(() => {
    const { innerWidth: w, innerHeight: h } = window;
    const clipped = [
      ...document.querySelectorAll(
        '.board, .player, .clock, .game-over, .over-actions, .actions, .streak, .start',
      ),
    ]
      .map((element) => ({ name: element.className, rect: element.getBoundingClientRect() }))
      .filter(({ rect }) => rect.left < -1 || rect.top < -1 || rect.right > w + 1 || rect.bottom > h + 1)
      .map(({ name }) => name);
    const scrolls = document.documentElement.scrollWidth > w || document.documentElement.scrollHeight > h;
    const crease = [...document.querySelectorAll('.board, .player, .area-moves, .panel')]
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width && rect.left < w / 2 - 1 && rect.right > w / 2 + 1;
      })
      .map((element) => element.className);
    return { clipped, scrolls, crease };
  });
  assert.deepEqual(result.clipped, [], `${label}: clipped`);
  assert.equal(result.scrolls, false, `${label}: page scrolls`);
  if (label.includes('duo-open')) assert.deepEqual(result.crease, [], `${label}: crosses the fold`);
}

const step = (message) => console.log(`ok - ${message}`);

try {
  // A full game on desktop, from setup to an interactive review.
  const page = await open(
    DESKTOP,
    { opponent: 1400, matchRating: false, side: 'w' },
    { recordVideo: { dir: `${OUT}/video`, size: DESKTOP }, deviceScaleFactor: 1 },
  );
  await assertFits(page, 'setup');
  await page.getByRole('button', { name: /^Play/ }).click();
  const ended = await playGame(page, { maxMoves: 26, drag: true });
  if (ended === 'stopped') {
    await page.getByRole('button', { name: 'Resign' }).click();
    await page.getByRole('button', { name: 'Confirm' }).click();
  }
  const started = Date.now();
  await page.waitForSelector('.king-badge');
  await page.waitForSelector('.game-over');
  await page.waitForTimeout(1500);
  await assertFits(page, 'result');
  await page.screenshot({ path: `${OUT}/result.png` });
  await page.getByRole('button', { name: /^Review 3 mistakes/ }).click({ timeout: 60_000 });
  const d = driver(page);
  await d.coach.waitFor();
  step(`game finished and was analysed in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const state = await saved(page);
  const [record] = state.games;
  console.log(
    `     ${record.outcome} by ${record.reason}, ${record.ratingBefore} → ${record.ratingAfter}, ${record.moves.length} plies`,
  );
  for (const { tag, kind, pattern, happened, playedOutcome, betterOutcome, lesson } of record.review.moments)
    console.log(`     [${tag}] ${kind} ${pattern}: ${happened}\n       ${playedOutcome} / ${betterOutcome}\n       ${lesson}`);
  const plies = record.review.moments.map(({ ply }) => ply);
  assert.deepEqual(plies, [...plies].sort((a, b) => a - b));
  assert.equal(await page.locator('.steps .pill').count(), 3);
  assert.notEqual(record.ratingAfter, record.ratingBefore);
  assert.equal(state.streak.count, 1);
  step('three mistakes in game order and the rating changed');

  const pause = () => page.waitForTimeout(800);
  const [first] = record.review.moments;
  await checkLayout(page, 'review');
  await pause();
  // Answer by moving pieces.
  if ((await d.coach.getAttribute('data-state')) === 'reply') {
    await d.move(first.refutationLine[0]);
    await d.state('punish');
    await pause();
    while (!(await d.control('Find a better move').count())) {
      await d.click(/^Next/);
      await pause();
    }
    await d.click('Find a better move');
    await pause();
  }
  if ((await d.coach.getAttribute('data-state')) === 'better') {
    await d.move(first.bestLine[0]);
    const piece = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' }[first.bestLine[0][4]];
    if (piece) await page.getByRole('button', { name: `Promote to ${piece}` }).click();
  }
  await d.state('result');
  await checkLayout(page, 'lesson result');
  await pause();

  // Explore one move.
  const board = new Chess(record.moves[first.ply - 1]?.fen);
  board.move({ from: first.bestLine[0].slice(0, 2), to: first.bestLine[0].slice(2, 4), promotion: first.bestLine[0][4] });
  const side = otherMove(board.fen(), first.bestLine[1]);
  if (side) {
    await d.move(side);
    await d.state('explore');
    await page.locator('[data-testid=lines][data-done=true], .lines-end').waitFor({ timeout: 8000 });
    assert.ok(await page.getByTestId('verdict').getAttribute('data-grade'));
    await checkLayout(page, 'exploring');
    await pause();
    await page.getByRole('button', { name: 'Back to the lesson' }).click();
  }
  for (const n of [2, 3]) {
    await d.click('Next mistake');
    assert.match(await page.locator('.mistake-count').innerText(), new RegExp(`^Mistake ${n} of 3`));
    await pause();
    await d.skipLesson();
    await pause();
  }
  await d.click('Recap');
  await d.state('recap');
  assert.match(await page.locator('[data-testid=streak]').innerText(), /1-day streak/);
  await checkLayout(page, 'recap');
  await pause();
  await d.game();
  // The final position may be checkmate, where the engine has nothing to add.
  await d.click('Prev');
  await d.engineDone();
  await page.locator('.moves button').first().click();
  await d.engineDone();
  await pause();
  step('review answers moves, explores, finishes each lesson and browses the game');
  await page.context().close();
  await page.video().saveAs(`${OUT}/chess-game-and-review.webm`);

  // The finished game again in each layout.
  const { active: _, ...finished } = state;
  for (const [name, viewport] of [
    ['chess-desktop', DESKTOP],
    ['duo-open', DUO_OPEN],
    ['duo-portrait', DUO_PORTRAIT],
    ['duo-closed', DUO_CLOSED],
    ['phone', { width: 390, height: 760 }],
  ]) {
    const duo = await open(viewport, finished, { hasTouch: true });
    await assertFits(duo, `${name} setup`);
    await duo.screenshot({ path: `${OUT}/${name}-setup.png` });
    await duo.locator('.history button').first().click();
    const r = driver(duo);
    await r.coach.waitFor();
    for (const pill of await duo.locator('.steps .pill').all()) {
      await pill.click();
      const again = r.coach.getByRole('button', { name: 'Try again' });
      if (await again.count()) await again.click();
      await checkLayout(duo, `${name} question`);
      await r.skipLesson();
      await checkLayout(duo, `${name} lesson`);
    }
    await duo.screenshot({ path: `${OUT}/${name}-review.png` });
    await r.recap();
    await checkLayout(duo, `${name} recap`);
    await r.click('New game');
    await duo.getByRole('button', { name: /^Play/ }).click();
    await playGame(duo, { maxMoves: 11 });
    await duo.waitForTimeout(300);
    await assertFits(duo, `${name} game`);
    await duo.screenshot({ path: `${OUT}/${name}-game.png` });
    await duo.context().close();
    step(`${name} layout fits`);
  }

  // Every state of the review in each layout, on the sample game.
  const sizes = [DUO_OPEN, DUO_PORTRAIT, DUO_CLOSED, { width: 390, height: 760 }, { width: 360, height: 640 }, DESKTOP, { width: 844, height: 390 }];
  for (let i = 0; i < sizes.length; i += 4) {
    await Promise.all(
      sizes.slice(i, i + 4).map(async (viewport) => {
        const tour = await openPage(browser, url, viewport, sampleSeed(), problems, { deviceScaleFactor: 1 });
        const name = `${viewport.width}x${viewport.height}`;
        await layoutTour(tour, name);
        await tour.context().close();
        step(`review layout fits at ${name}`);
      }),
    );
  }

  // Promotion, resuming a saved game and losing on time.
  const chess = new Chess();
  const moves = 'a4 b5 axb5 a6 bxa6 h6 a7 g6'.split(' ').map((san) => {
    const move = chess.move(san);
    return { san, uci: move.from + move.to, fen: chess.fen(), clock: 500_000, spent: 1000 };
  });
  const late = await open(DUO_CLOSED, {
    active: { id: 'seed', color: 'w', elo: 1000, moves, clocks: { w: 9000, b: 500_000 } },
  });
  for (const square of ['a7', 'b8']) await late.mouse.click(...(await point(late, square)));
  await late.waitForTimeout(200);
  await late.screenshot({ path: `${OUT}/promotion.png` });
  await late.getByRole('button', { name: 'Promote to knight' }).click();
  await late.waitForFunction(() => JSON.parse(localStorage.getItem('chess.v1')).active.moves.length === 10);
  assert.equal((await saved(late)).active.moves[8].san, 'axb8=N');
  await late.waitForSelector('.game-over.loss', { timeout: 15_000 });
  assert.equal((await saved(late)).games[0].reason, 'timeout');
  step('underpromotion, resume and flag fall');

  assert.deepEqual(problems, []);
  step('no page errors');
} finally {
  await browser.close();
  await server.close();
}
process.exit(0);
