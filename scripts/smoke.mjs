/**
 * Plays real games against the production build in headless Chrome.
 * Usage: npm run build && npm run smoke   (CHROME and OUT override the paths)
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { Chess } from 'chess.js';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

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
    await page.waitForSelector('.game[data-turn=user], .review', { timeout: 30_000 });
    if (await page.locator('.review').count()) return 'finished';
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
        '.board, .player, .clock, .actions, .transport, .result-header, .next, .streak, .start, .pills',
      ),
    ]
      .map((element) => ({ name: element.className, rect: element.getBoundingClientRect() }))
      .filter(({ rect }) => rect.left < -1 || rect.top < -1 || rect.right > w + 1 || rect.bottom > h + 1)
      .map(({ name }) => name);
    const scrolls = document.documentElement.scrollWidth > w || document.documentElement.scrollHeight > h;
    const crease = [...document.querySelectorAll('.board, .player, .area-moves, .feedback, .replay, .panel')]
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
  await page.waitForSelector('[data-testid=feedback-card]', { timeout: 60_000 });
  step(`game finished and was analysed in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const state = await saved(page);
  const [record] = state.games;
  console.log(
    `     ${record.outcome} by ${record.reason}, ${record.ratingBefore} → ${record.ratingAfter}, ${record.moves.length} plies`,
  );
  for (const { tag, title, body, lesson } of record.review.moments)
    console.log(`     [${tag}] ${title}\n       ${body}\n       ${lesson}`);
  assert.equal(await page.locator('[data-testid=feedback-card]').count(), 3);
  assert.notEqual(record.ratingAfter, record.ratingBefore);
  assert.equal(state.streak.count, 1);
  assert.match(await page.locator('[data-testid=streak]').innerText(), /1-day streak/);
  step('three feedback cards, rating change and streak shown');

  assert.equal(await page.locator('[data-arrow]').count(), 2);
  await page.waitForTimeout(900);
  await assertFits(page, 'review');
  const signature = () =>
    page.locator('.piece').evaluateAll((all) =>
      all
        .map((e) => e.dataset.piece + e.dataset.square)
        .sort()
        .join(),
    );
  const before = await signature();
  await page.getByRole('button', { name: 'Step forward' }).click();
  assert.notEqual(await signature(), before);
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: /^Best line/ }).click();
  assert.equal(await signature(), before);
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('[aria-label="Step forward"]').disabled, null, { timeout: 12_000 });
  assert.notEqual(await signature(), before);
  await page.locator('.card-head').nth(2).click();
  assert.equal(await page.locator('[data-arrow]').count(), 2);
  await page.waitForTimeout(900);
  await page.getByRole('tab', { name: 'All moves' }).click();
  await page.locator('.moves button').first().click();
  assert.match(await signature(), /wpe4|wp.4|wn/);
  await page.waitForTimeout(900);
  step('replay steps, plays, switches line and browses the game');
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
    await duo.waitForSelector('[data-arrow]');
    await duo.waitForTimeout(400);
    await assertFits(duo, `${name} review`);
    await duo.screenshot({ path: `${OUT}/${name}-review.png` });
    await duo.getByRole('button', { name: 'New game' }).click();
    await duo.getByRole('button', { name: /^Play/ }).click();
    await playGame(duo, { maxMoves: 11 });
    await duo.waitForTimeout(300);
    await assertFits(duo, `${name} game`);
    await duo.screenshot({ path: `${OUT}/${name}-game.png` });
    await duo.context().close();
    step(`${name} layout fits`);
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
  await late.waitForSelector('.review', { timeout: 15_000 });
  assert.equal((await saved(late)).games[0].reason, 'timeout');
  step('underpromotion, resume and flag fall');

  assert.deepEqual(problems, []);
  step('no page errors');
} finally {
  await browser.close();
  await server.close();
}
process.exit(0);
