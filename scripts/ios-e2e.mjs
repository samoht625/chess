/**
 * Runs the iOS bundle in headless Chrome against a stand-in for the native shell.
 * Usage: npm run build:ios && npm run e2e:ios   (CHROME overrides the browser path)
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { layoutFor } from '../src/ios/layout.ts';
import { DEVICES, serveApp } from './ios-shell.mjs';
import { seedFor, stageScript } from './ios-stage.mjs';
import { checkLayout, driver, layoutTour, sampleSeed } from './review-flows.mjs';
import { gameFrom } from './sample.ts';

const app = await serveApp(4191);

const saved = (page) => page.evaluate(() => JSON.parse(window.__tinychessBoot.store['chess.v1'] ?? '{}'));
const sent = (page, t) => page.evaluate((t) => window.shellLog.filter((m) => m.t === t), t);
/** The haptics felt since the last call. */
const felt = (page) =>
  page.evaluate(() => {
    const kinds = window.shellLog.filter((m) => m.t === 'haptic').map((m) => m.kind);
    window.shellLog = window.shellLog.filter((m) => m.t !== 'haptic');
    return kinds;
  });
const pause = (page, on) => page.evaluate((on) => window.__tinychessShell.pause(on), on);
const clock = (page) => page.locator('.clock.running').textContent();
const turn = (page, who = 'user') => page.locator(`.game[data-turn=${who}]`).waitFor({ timeout: 30_000 });
const game = (sans, extra = {}) => ({
  sound: false,
  active: { id: 'test', color: 'w', elo: 1200, opponent: 'test', moves: gameFrom(sans.split(' ')), clocks: { w: 500_000, b: 500_000 }, ...extra },
});
// The same game the simulator test uses.
const SWIFT_SEED = JSON.parse(/seed = #"(.*)"#/.exec(readFileSync('ios/TinyChessTests/GameBundleTests.swift', 'utf8'))[1]);

async function play() {
  const page = await app.open('iphone', { seed: { side: 'w', sound: false }, touch: true });
  const d = driver(page, { touch: true });
  await page.waitForFunction(() => window.shellLog.some((m) => m.t === 'ready'));
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).userSelect), 'none');

  await d.press(page.locator('.start'));
  await turn(page);
  assert.match(await page.locator('.area-bottom .player-name').textContent(), /^You/);
  assert.deepEqual((await sent(page, 'match')).at(-1), { t: 'match', on: true });
  await d.tap('e2');
  await page.waitForTimeout(120);
  await d.tap('e4');
  assert.deepEqual(await felt(page), ['pickup', 'drop']);
  await turn(page);
  assert.equal((await saved(page)).active.moves.length, 2);
  assert.equal(await page.evaluate(() => localStorage.length), 0, 'nothing goes to browser storage');

  // Away from the app the clock stands still, and its time is saved.
  await page.waitForTimeout(300);
  await pause(page, true);
  const before = await clock(page);
  assert.ok((await saved(page)).active.clocks.w < 600_000);
  await page.waitForTimeout(2200);
  assert.equal(await clock(page), before);
  await pause(page, false);
  assert.equal(await clock(page), before);
  await page.waitForFunction((before) => document.querySelector('.clock.running').textContent !== before, before, { timeout: 3000 });

  // Settings.
  await d.press(page.locator('.actions [aria-label=Settings]'));
  const haptics = page.getByRole('switch', { name: /Haptics/ });
  assert.equal(await haptics.getAttribute('aria-checked'), 'true');
  await d.press(haptics);
  assert.deepEqual((await sent(page, 'hapticsOn')).at(-1), { t: 'hapticsOn', on: false });
  await d.press(page.getByRole('button', { name: 'Support' }));
  await d.press(page.getByRole('button', { name: 'Privacy Policy' }));
  await d.press(page.getByRole('button', { name: 'Open-source licences' }));
  await page.locator('.licences', { hasText: 'GNU GENERAL PUBLIC LICENSE' }).waitFor();
  await d.press(page.getByRole('button', { name: 'Source code' }));
  assert.deepEqual((await sent(page, 'open')).map((m) => m.page), ['support', 'privacy', 'source']);
  await d.press(page.getByRole('button', { name: 'Back to settings' }));
  await d.press(page.getByRole('button', { name: 'Close settings' }));
  await page.locator('.settings').waitFor({ state: 'detached' });

  // A relaunch brings back the game and the setting.
  await page.reload();
  await turn(page);
  assert.equal((await saved(page)).active.moves.length, 2);
  await d.tap('d2');
  assert.deepEqual(await felt(page), []);
  await d.press(page.locator('.actions [aria-label=Settings]'));
  await d.press(haptics);
  assert.deepEqual(await felt(page), ['found']);
  await d.press(page.getByRole('button', { name: 'Close settings' }));

  await d.press(page.getByRole('button', { name: 'Resign' }));
  await d.press(page.getByRole('button', { name: 'Confirm' }));
  await page.locator('.game-over').waitFor();
  assert.deepEqual(await felt(page), ['loss']);
  assert.equal((await saved(page)).games.length, 1);
  assert.deepEqual((await sent(page, 'match')).at(-1), { t: 'match', on: false });
  await page.context().close();
}

async function moments() {
  // The engine answers from inside the bundle, and waits while the app is away.
  let page = await app.open('iphone', { seed: SWIFT_SEED });
  await page.locator('.game').waitFor();
  await pause(page, true);
  await page.locator('html[data-engine=searched]').waitFor({ state: 'attached', timeout: 30_000 });
  await page.waitForTimeout(2500);
  assert.equal(await page.locator('.game').getAttribute('data-turn'), 'engine');
  await pause(page, false);
  await turn(page);
  assert.equal((await saved(page)).active.moves.length, 9);
  await page.context().close();

  // A capture, then the low-time warning.
  page = await app.open('iphone', { seed: game('e4 d5', { clocks: { w: 31_500, b: 500_000 } }) });
  await driver(page).drag('e4d5');
  assert.ok((await felt(page)).includes('capture'));
  await page.context().close();
  page = await app.open('iphone', { seed: game('e4 e5', { clocks: { w: 31_000, b: 500_000 } }) });
  await page.waitForFunction(() => window.shellLog.some((m) => m.kind === 'lowtime'), null, { timeout: 5000 });
  await page.context().close();

  // Checkmate.
  page = await app.open('iphone', { seed: seedFor('win') });
  await driver(page).move('d1d8');
  await page.locator('.game-over').waitFor();
  assert.equal((await felt(page)).at(-1), 'win');
  await page.context().close();

  // The review.
  page = await app.open('iphone', { seed: sampleSeed() });
  const d = driver(page);
  await d.open();
  await d.state('reply');
  await d.move('d8d4');
  await d.state('punish');
  assert.ok((await felt(page)).includes('found'));
  await page.waitForTimeout(300);
  await d.click('Back one move');
  assert.deepEqual(await felt(page), ['step']);
  await page.context().close();
}

/** Everything to see or touch is inside the safe area and clear of the camera and a bent hinge. */
async function checkClear(page, device, label) {
  const { viewport, insets } = DEVICES[device];
  const layout = layoutFor(insets, viewport.width, viewport.height);
  const wrong = await page.evaluate(
    ({ layout, covered, bent }) => {
      const out = [];
      const parts = document.querySelectorAll('.board, .clock, .player-name, .screen button, .settings-body, .coach, .dock');
      for (const part of parts) {
        const b = part.getBoundingClientRect();
        if (!b.width || !b.height || getComputedStyle(part).visibility === 'hidden') continue;
        if (part.closest('.moves, .chips, .history, .graph, [inert]')) continue;
        if (document.querySelector('.settings') && !part.closest('.settings')) continue;
        const name = `${part.className?.baseVal ?? part.className} "${(part.getAttribute('aria-label') ?? part.textContent).trim().slice(0, 20)}"`;
        const scrolls = part.closest('.setup .panel, .coach');
        if (b.left < layout.left - 1 || b.right > innerWidth - layout.right + 1) out.push(`${name} outside the sides`);
        if (!scrolls && (b.top < layout.top - 1 || b.bottom > innerHeight - Math.min(layout.bottom, 20) + 1)) out.push(`${name} outside top or bottom`);
        for (const r of covered) {
          if (b.left < r.x + r.width - 1 && b.right > r.x + 1 && b.top < r.y + r.height - 1 && b.bottom > r.y + 1) out.push(`${name} is covered`);
        }
        if (bent && !scrolls && !part.closest('.settings')) {
          const [from, to] = bent.axis === 'x' ? [b.left, b.right] : [b.top, b.bottom];
          if (from < bent.at + bent.gap - 1 && to > bent.at - bent.gap + 1) out.push(`${name} is on the hinge`);
        }
      }
      return out;
    },
    { layout, covered: insets.occlusions ?? [], bent: insets.fold?.active ? layout.fold : null },
  );
  assert.deepEqual(wrong, [], `${label}`);
}

const LEAST = {
  iphone: [400, 400],
  'iphone-side': [360, 300],
  'duo-folded': [420, 296],
  'duo-folded-side': [264, 224],
  'duo-open': [448, 448],
  'duo-book': [440, 440],
  'duo-upright': [600, 440],
  'duo-table': [360, 380],
  ipad: [860, 800],
  'ipad-upright': [900, 800],
  'ipad-mini': [680, 600],
};

async function layouts(device) {
  for (const scene of ['home', 'settings', 'game', 'win', 'result']) {
    const page = await app.open(device, { stage: stageScript(scene), haptics: !device.startsWith('ipad') });
    const label = `${device} ${scene}`;
    await checkClear(page, device, label);
    if (scene === 'settings' && device.startsWith('ipad')) assert.equal(await page.getByRole('switch').count(), 1);
    if (scene === 'game') {
      const { width } = await page.locator('.board').boundingBox();
      assert.ok(width >= LEAST[device][0], `${label}: board ${width}`);
    }
    if (scene === 'result') await checkLayout(page, label, LEAST[device][1]);
    await page.context().close();
  }
}

async function tour(device) {
  const page = await app.open(device, { seed: sampleSeed() });
  await layoutTour(page, device, undefined, LEAST[device][1]);
  await page.context().close();
}

/** Opening and closing the Duo mid-game keeps the game. */
async function unfold() {
  const page = await app.open('duo-folded', { seed: seedFor('game') });
  await turn(page);
  await page.evaluate(() => (window.same = true));
  for (const device of ['duo-open', 'duo-book', 'duo-table', 'duo-folded']) {
    await page.evaluate((insets) => window.__tinychessShell.insets(insets), DEVICES[device].insets);
    await page.setViewportSize(DEVICES[device].viewport);
    await page.waitForTimeout(100);
    await checkClear(page, device, `unfolding to ${device}`);
  }
  assert.ok(await page.evaluate(() => window.same));
  await page.context().close();
}

const failed = [];
const step = async (name, work) => {
  try {
    await work();
    console.log(`ok  ${name}`);
  } catch (error) {
    failed.push(name);
    console.error(`FAILED  ${name}\n${error.stack ?? error}`);
  }
};

try {
  await Promise.all([step('play', play), step('moments', moments), step('unfold', unfold)]);
  const devices = Object.keys(DEVICES);
  for (let i = 0; i < devices.length; i += 4) {
    await Promise.all(devices.slice(i, i + 4).map((device) => step(`layout ${device}`, () => layouts(device))));
  }
  await Promise.all(['iphone', 'duo-folded', 'duo-open', 'ipad'].map((device) => step(`review ${device}`, () => tour(device))));
  assert.deepEqual(failed, []);
  assert.deepEqual(app.problems, []);
} finally {
  await app.close();
}
