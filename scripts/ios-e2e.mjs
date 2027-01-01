/**
 * Runs the iOS bundle in headless Chrome against a stand-in for the native shell.
 * Usage: npm run build:ios && npm run e2e:ios   (CHROME overrides the browser path, ONLY picks steps by name)
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { layoutFor } from '../src/ios/layout.ts';
import { DEVICES, serveApp, WINDOWS } from './ios-shell.mjs';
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
  const { viewport, insets } = DEVICES[device] ?? WINDOWS[device];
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
const ALL = { ...DEVICES, ...WINDOWS };

/** The least board an iPad window should give: most of the short side, less what the panel needs. */
function leastIn(device) {
  if (LEAST[device]) return LEAST[device];
  const { viewport: { width: w, height: h }, insets } = ALL[device];
  if (w > h) return [Math.min(h - 120, w - 420), Math.min(h - 240, w - 440)];
  return [Math.min(w - 70, h - 380 - insets.top), Math.min(w - 70, h - 520 - insets.top)];
}

/** In a wide window the panel stands beside the board; in a tall one, under it. */
async function checkArrangement(page, device, panel, label) {
  const { width, height } = ALL[device].viewport;
  const board = await page.locator('.board').boundingBox();
  const side = await page.locator(panel).boundingBox();
  if (width > height) assert.ok(side.x >= board.x + board.width - 1, `${label}: ${panel} is not beside the board`);
  else assert.ok(side.y >= board.y + board.height - 1, `${label}: ${panel} is not under the board`);
}

async function layouts(device, scenes = ['home', 'settings', 'game', 'win', 'result']) {
  const [leastGame, leastReview] = leastIn(device);
  for (const scene of scenes) {
    const page = await app.open(device, { stage: stageScript(scene) });
    const label = `${device} ${scene}`;
    await checkClear(page, device, label);
    if (scene === 'settings' && ALL[device].tablet) assert.equal(await page.getByRole('switch').count(), 1);
    if (scene === 'game') {
      const { width } = await page.locator('.board').boundingBox();
      assert.ok(width >= leastGame, `${label}: board ${width}`);
      await checkArrangement(page, device, '.area-moves', label);
    }
    if (scene === 'result') {
      await checkArrangement(page, device, '.coach', label);
      await checkLayout(page, label, leastReview);
    }
    await page.context().close();
  }
}

async function tour(device) {
  const page = await app.open(device, { seed: sampleSeed() });
  await layoutTour(page, device, undefined, leastIn(device)[1]);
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

async function resize(page, device) {
  await page.evaluate((insets) => window.__tinychessShell.insets(insets), ALL[device].insets);
  await page.setViewportSize(ALL[device].viewport);
  await page.waitForTimeout(80);
}

const seconds = (text) => text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);

async function centre(page, square) {
  const box = await page.locator('.board').boundingBox();
  return [box.x + ((square.charCodeAt(0) - 97 + 0.5) * box.width) / 8, box.y + ((8 - Number(square[1]) + 0.5) * box.height) / 8];
}

/** Rotating an iPad and resizing its window keeps the game, the clock, the chosen piece and the lesson. */
async function windows() {
  const shapes = ['ipad-upright', 'split-half', 'split-third', 'slide-over', 'window-wide', 'window-low', 'ipad-mini-side', 'ipad'];
  let page = await app.open('ipad', { seed: game('e4 e5 Nf3 Nc6') });
  await turn(page);
  await page.evaluate(() => (window.same = document.querySelector('.game')));
  await driver(page).tap('f1');
  await page.waitForTimeout(1100);
  let last = seconds(await clock(page));
  assert.ok(last < 500);
  for (const shape of shapes) {
    await resize(page, shape);
    await checkClear(page, shape, `resized to ${shape}`);
    await checkArrangement(page, shape, '.area-moves', shape);
    const now = seconds(await clock(page));
    assert.ok(now <= last && now > last - 5, `${shape}: clock went from ${last} to ${now}`);
    last = now;
    assert.equal(await page.locator('.square.selected').count(), 1, `${shape}: selection lost`);
  }
  // A resize in the middle of a drag puts the piece back.
  await page.mouse.move(...(await centre(page, 'f1')));
  await page.mouse.down();
  await page.mouse.move(...(await centre(page, 'c4')), { steps: 5 });
  await resize(page, 'window-wide');
  await page.mouse.up();
  assert.equal(await page.locator('.piece.dragging').count(), 0);
  assert.equal((await saved(page)).active.moves.length, 4);
  await driver(page).tap('c4');
  assert.equal((await saved(page)).active.moves[4].san, 'Bc4');
  await resize(page, 'split-half');
  await turn(page);
  assert.ok(await page.evaluate(() => window.same === document.querySelector('.game')));
  await page.context().close();

  page = await app.open('ipad', { seed: sampleSeed() });
  const d = driver(page);
  await d.open();
  await d.state('reply');
  await d.move('d8d4');
  await d.state('punish');
  for (const shape of shapes) {
    await resize(page, shape);
    await d.state('punish');
    await checkArrangement(page, shape, '.coach', shape);
  }
  await page.context().close();
}

/** Apple Pencil, trackpad and keyboard. */
async function inputs() {
  let page = await app.open('ipad-air-side', { seed: { side: 'w', sound: false } });
  const shellKey = (key, command = false) => page.evaluate(([key, command]) => window.__tinychessShell.key(key, command), [key, command]);
  await page.locator('.start').waitFor();

  // A slider keeps the arrow keys.
  await page.locator('input[type=range]').focus();
  assert.deepEqual((await sent(page, 'typing')).at(-1), { t: 'typing', on: true });
  await page.locator('input[type=range]').blur();
  await page.waitForFunction(() => window.shellLog.filter((m) => m.t === 'typing').at(-1).on === false);

  await shellKey(',', true);
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
  await page.locator('.shortcuts').waitFor();
  await shellKey('Escape');
  await page.locator('.settings').waitFor({ state: 'detached' });

  await shellKey('Enter');
  await turn(page);

  // Trackpad: hovering shows the target, and dragging keeps the piece under the pointer.
  const d = driver(page);
  await d.tap('e2');
  await page.mouse.move(...(await centre(page, 'e4')), { steps: 3 });
  await page.locator('.board.aiming .square.hover').waitFor();
  await page.mouse.click(...(await centre(page, 'e4')), { button: 'right' });
  assert.equal(await page.locator('.square.selected').count(), 0);
  await page.mouse.move(...(await centre(page, 'e2')));
  await page.mouse.down();
  await page.mouse.move(...(await centre(page, 'e4')), { steps: 6 });
  assert.equal(await page.locator('.piece.dragging:not(.touch)').count(), 1);
  await page.mouse.up();
  await turn(page);

  // Pencil.
  const cdp = await page.context().newCDPSession(page);
  const pen = (type, [x, y], buttons) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1, pointerType: 'pen' });
  const from = await centre(page, 'g1');
  const to = await centre(page, 'f3');
  await pen('mousePressed', from, 1);
  for (let i = 1; i <= 6; i++) await pen('mouseMoved', [from[0] + ((to[0] - from[0]) * i) / 6, from[1] + ((to[1] - from[1]) * i) / 6], 1);
  assert.equal(await page.locator('.piece.dragging:not(.touch)').count(), 1);
  await pen('mouseReleased', to, 0);
  assert.equal((await saved(page)).active.moves[2].san, 'Nf3');
  await turn(page);

  // Keyboard: M, then arrows and Return play a2-a4.
  await shellKey('m');
  assert.equal(await page.locator('[data-cursor]').getAttribute('data-cursor'), 'e2');
  for (let i = 0; i < 4; i++) await shellKey('ArrowLeft');
  await shellKey('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  assert.equal((await saved(page)).active.moves[4].san, 'a4');
  await turn(page);
  assert.equal(await page.locator('[data-cursor]').getAttribute('data-cursor'), 'a4');
  await shellKey('Escape');
  assert.equal(await page.locator('[data-cursor]').count(), 0);
  await shellKey('f');
  assert.match(await page.locator('.board').getAttribute('aria-label'), /Black/);
  await shellKey('ArrowLeft');
  await page.getByRole('button', { name: 'Back to live' }).waitFor();
  await page.context().close();

  page = await app.open('ipad', { seed: sampleSeed() });
  const r = driver(page);
  await r.open();
  await r.state('reply');
  await shellKey('h');
  await page.locator('.hint').waitFor();
  await shellKey('s');
  await r.state('punish');
  await shellKey('Enter');
  await shellKey('g');
  await page.locator('.review[data-place=game]').waitFor();
  await page.context().close();
}

const failed = [];
const only = process.env.ONLY;
const step = async (name, work) => {
  if (only && !new RegExp(only).test(name)) return;
  try {
    await work();
    console.log(`ok  ${name}`);
  } catch (error) {
    failed.push(name);
    console.error(`FAILED  ${name}\n${error.stack ?? error}`);
  }
};

try {
  const batches = async (names, work, size = 4) => {
    for (let i = 0; i < names.length; i += size) await Promise.all(names.slice(i, i + size).map(work));
  };
  await Promise.all([step('play', play), step('moments', moments), step('unfold', unfold), step('windows', windows), step('inputs', inputs)]);
  await batches(Object.keys(DEVICES), (device) => step(`layout ${device}`, () => layouts(device)));
  await batches(Object.keys(WINDOWS), (device) => step(`layout ${device}`, () => layouts(device, ['home', 'game', 'win', 'result'])), 6);
  await batches(['iphone', 'duo-folded', 'duo-open', 'ipad', 'ipad-mini', 'ipad-mini-side', 'split-third', 'window-wide'], (device) =>
    step(`review ${device}`, () => tour(device)),
  );
  assert.deepEqual(failed, []);
  assert.deepEqual(app.problems, []);
} finally {
  await app.close();
}
