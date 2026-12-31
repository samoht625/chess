/**
 * Playwright flows through the coached review, on the sample game, against the production build.
 * Usage: npm run build && npm run e2e   (CHROME and OUT override the paths; ONLY=duo|phone|keys|edges|layout narrows it)
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { DUO, driver, keyboardFlow, layoutTour, openPage, PHONE, reviewFlow, sampleSeed, seedWith } from './review-flows.mjs';
import { sample, sampleRecord } from './sample.ts';

const OUT = process.env.OUT ?? 'smoke-output/review';
const CHROME = process.env.CHROME ?? '/usr/local/bin/google-chrome';
const ONLY = process.env.ONLY;
const run = (name) => !ONLY || ONLY.split(',').includes(name);

mkdirSync(OUT, { recursive: true });
const server = await preview({ preview: { port: 4198 }, logLevel: 'error' });
const url = 'http://localhost:4198/';
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const problems = [];
const open = (viewport, seed = sampleSeed(), options) => openPage(browser, url, viewport, seed, problems, options);
const ok = (message) => console.log(`ok - ${message}`);

async function flow(name, viewport, touch) {
  const page = await open(viewport, sampleSeed(), { hasTouch: touch });
  try {
    await reviewFlow(page, { touch, shot: (s) => page.screenshot({ path: `${OUT}/${name}-${s}.png` }) });
  } catch (error) {
    await page.screenshot({ path: `${OUT}/${name}-FAILED.png` });
    throw error;
  }
  await page.context().close();
  ok(`${name}: the whole review`);
}

async function edges() {
  // 7: no mistakes.
  const clean = sampleRecord();
  clean.review.moments = [];
  let page = await open(DUO, seedWith(clean));
  let d = driver(page);
  await d.open();
  await d.state('recap');
  assert.match(await d.coach.textContent(), /Nothing to criticise\. Every move you made matched the engine’s first choice\./);
  assert.equal(await page.getByTestId('focus').count(), 0);
  await page.context().close();
  ok('a game without mistakes opens on the recap');

  // 6, 44, 47: an old review is worked out again.
  const old = { ...sampleRecord(), review: { version: 2, ...sample.review } };
  page = await open(DUO, seedWith(old));
  d = driver(page);
  await d.open();
  await d.state('waiting');
  assert.equal(await d.label(), 'Reviewing your game');
  assert.equal(await page.locator('.piece.movable').count(), 0);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/duo-11-waiting.png` });
  await page.locator('[data-place=lesson]').waitFor({ timeout: 60_000 });
  const [game] = (await d.saved()).games;
  assert.equal(game.review.version, 3);
  assert.equal(game.ratingAfter, old.ratingAfter);
  assert.equal(game.moves.length, old.moves.length);
  for (const m of game.review.moments) for (const k of ['kind', 'pattern', 'happened', 'playedOutcome', 'betterOutcome']) assert.ok(m[k], k);
  assert.equal((await d.engine()).live, 1);
  await page.context().close();
  ok('an old review is analysed again and opens on lesson 1');

  // Stepping away while waiting.
  const short = { ...sampleRecord(), moves: sampleRecord().moves.slice(0, 30), review: undefined };
  page = await open(PHONE, seedWith(short));
  d = driver(page);
  await d.open();
  await d.state('waiting');
  await page.screenshot({ path: `${OUT}/phone-11-waiting.png` });
  await d.click('Prev');
  await d.control('Start the review').waitFor({ timeout: 60_000 });
  await d.click('Start the review');
  await page.locator('[data-place=lesson]').waitFor();
  await page.context().close();
  ok('stepping away while waiting offers Start the review');

  // The engine stops.
  page = await open(DUO);
  d = driver(page);
  await page.context().route('**/*.wasm', (route) => route.abort());
  await page.reload();
  await d.open();
  await d.move('d8d4');
  await d.move('e5g4');
  await page.getByText('The engine stopped.').waitFor({ timeout: 90_000 });
  await d.click('Back one move');
  await d.press(page.getByRole('button', { name: 'Back to the lesson' }));
  await d.click(/^Next/);
  assert.equal(await d.current(), '8. Qe2');
  await page.context().close();
  problems.length = 0;
  ok('stored lines still work when the engine stops');
}

try {
  if (run('edges')) await edges();
  await Promise.all([run('duo') && flow('duo', DUO, false), run('phone') && flow('phone', PHONE, true)]);
  if (run('keys')) {
    const page = await open({ width: 1440, height: 900 }, sampleSeed(), { deviceScaleFactor: 1 });
    await keyboardFlow(page);
    await page.context().close();
    ok('keys and quick stepping');
  }
  if (run('layout')) {
    const sizes = [[951, 669], [669, 951], [466, 678], [390, 760], [360, 640], [1440, 900], [844, 390]];
    for (let i = 0; i < sizes.length; i += 4) {
      await Promise.all(
        sizes.slice(i, i + 4).map(async ([width, height]) => {
          const page = await open({ width, height }, sampleSeed(), { deviceScaleFactor: 1 });
          await layoutTour(page, `${width}x${height}`, (s) => page.screenshot({ path: `${OUT}/layout-${width}x${height}-${s}.png` }));
          await page.context().close();
          ok(`layout at ${width}x${height}`);
        }),
      );
    }
  }
  assert.deepEqual(problems, []);
  ok('no page errors');
} finally {
  await browser.close();
  await server.close();
}
process.exit(0);
