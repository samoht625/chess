import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { shellKV } from '../src/ios/bridge.ts';
import { prelude } from '../src/ios/engine.ts';
import { layoutFor } from '../src/ios/layout.ts';
import { Feel } from '../src/lib/haptics.ts';
import { load, save } from '../src/lib/storage.ts';
import { pacificDay, streakDay } from '../src/lib/streak.ts';
import { HAPTICS, type Haptic, isSuspended, platform, setSuspended, whenActive } from '../src/platform.ts';
import { appPage } from '../vite.ios.config.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const PRIVACY = 'https://chess.tido.site/privacy/';

function feeler() {
  let now = 0;
  const felt: Haptic[] = [];
  const feel = new Feel(
    () => now,
    (kind) => felt.push(kind),
  );
  return { feel, felt, wait: (ms: number) => (now += ms) };
}

test('each kind of move has its own feel', () => {
  const { feel, felt, wait } = feeler();
  const act = (action: () => void) => {
    action();
    wait(500);
  };
  act(() => feel.pickup());
  act(() => feel.move('e4', true));
  act(() => feel.move('e5', false));
  act(() => feel.move('exd5', false));
  act(() => feel.move('Bxf7+', true));
  act(() => feel.move('Qh7#', true));
  act(() => feel.end('win'));
  act(() => feel.lowTime());
  assert.deepEqual(felt, ['pickup', 'drop', 'capture', 'check', 'win', 'lowtime']);
});

test('light ticks never pile up', () => {
  const { feel, felt, wait } = feeler();
  for (let i = 0; i < 10; i++) {
    feel.step();
    wait(20);
  }
  assert.equal(felt.length, 3);
  felt.length = 0;
  feel.move('exd5', true);
  wait(100);
  feel.pickup();
  assert.deepEqual(felt, ['capture']);
});

test('the shell has a pattern for every haptic', () => {
  const swift = read('ios/TinyChess/Haptics.swift');
  const kinds = /static let kinds = \[(.*)\]/.exec(swift)![1];
  assert.deepEqual(JSON.parse(`[${kinds}]`), [...HAPTICS]);
  for (const kind of HAPTICS) assert.ok(swift.includes(`case "${kind}":`), kind);
});

test('games are kept in the shell store', () => {
  const writes: [string, string | null][] = [];
  platform.store = shellKV({ 'chess.v1': '{"rating":1500}' }, (key, value) => writes.push([key, value]));
  try {
    const saved = load();
    assert.equal(saved.rating, 1500);
    assert.equal(saved.haptics, true);
    save({ ...saved, haptics: false });
    save({ ...saved, haptics: false });
    assert.equal(writes.length, 1);
    assert.equal(writes[0][0], 'chess.v1');
    assert.equal(load().haptics, false);
  } finally {
    platform.store = null;
  }
});

test('waiting work goes on when the app comes back', async () => {
  await whenActive();
  setSuspended(true);
  assert.ok(isSuspended());
  let resumed = false;
  const waiting = whenActive().then(() => (resumed = true));
  await Promise.resolve();
  assert.equal(resumed, false);
  setSuspended(false);
  await waiting;
  assert.equal(resumed, true);
});

test('streak days follow the device in the app', () => {
  const at = new Date(2027, 0, 5, 0, 30).getTime();
  assert.equal(streakDay(at), pacificDay(at));
  platform.localDays = true;
  try {
    assert.equal(streakDay(at), '2027-01-05');
  } finally {
    platform.localDays = false;
  }
});

test('the folded Duo gives back the column under its camera', () => {
  const insets = { top: 0, right: 84, bottom: 34, left: 0 };
  const occlusions = [
    { x: 399.7, y: 29.3, width: 37, height: 37 },
    { x: 382, y: 0, width: 84, height: 82 },
  ];
  const layout = layoutFor({ ...insets, occlusions }, 466, 678);
  assert.deepEqual(layout.corner, { side: 'right', width: 84, height: 82 });
  assert.equal(layout.right, 0);
  assert.equal(layout.bottom, 24);
  // Without knowing what covers the column, or when that reaches far down, the column stays free.
  assert.equal(layoutFor(insets, 466, 678).right, 84);
  assert.equal(layoutFor({ ...insets, occlusions: [{ x: 382, y: 0, width: 84, height: 174 }] }, 466, 678).right, 84);
  assert.equal(layoutFor({ ...insets, occlusions }, 678, 466).right, 84);
});

test('the hinge divides the layout', () => {
  const insets = { top: 0, right: 0, bottom: 34, left: 0 };
  const fold = { x: 475.5, y: 334.5, size: 40 };
  assert.deepEqual(layoutFor({ ...insets, fold }, 951, 669).fold, { axis: 'x', at: 475.5, gap: 12 });
  assert.deepEqual(layoutFor({ ...insets, fold: { ...fold, active: true } }, 951, 669).fold, { axis: 'x', at: 475.5, gap: 20 });
  const across = { x: 334.5, y: 475.5, size: 40 };
  assert.equal(layoutFor({ ...insets, fold: across }, 669, 951).fold, null);
  assert.equal(layoutFor({ ...insets, fold: { ...across, active: true } }, 669, 951).fold?.axis, 'y');
  assert.equal(layoutFor({ top: 62, right: 0, bottom: 34, left: 0 }, 402, 874).top, 62);
});

test('the engine gets its WebAssembly from inside the worker', async () => {
  const empty = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]);
  const wasm = { instantiate: WebAssembly.instantiate, instantiateStreaming: WebAssembly.instantiateStreaming };
  const self: { fetch?: (url: string) => Promise<Response> } = {};
  runInNewContext(prelude(empty.toString('base64')), { self, atob, Uint8Array, Response, WebAssembly: wasm });
  const { instance } = await wasm.instantiateStreaming(self.fetch!('engine.wasm'));
  assert.ok(instance instanceof WebAssembly.Instance);
});

test('the app page starts the iOS entry and loads nothing from outside', () => {
  const page = appPage(read('index.html'));
  assert.ok(page.includes('/src/ios/main.tsx'));
  assert.ok(page.includes('<title>Tiny Chess</title>'));
  assert.ok(!page.includes('https://') && !page.includes('site-pages') && !page.includes('<link'));
});

test('the privacy address in App Store Connect leads to the privacy page', () => {
  const meta = JSON.parse(read('app-store/metadata.json'));
  assert.equal(meta.appInfoLocalization.privacyPolicyUrl, PRIVACY);
  assert.ok(read('ios/TinyChess/GameBundle.swift').includes(`"${PRIVACY}"`));
  const redirect = /<script id="site-pages">(.*)<\/script>/.exec(read('index.html'))![1];
  for (const url of [PRIVACY, meta.versionLocalization.supportUrl]) {
    const { pathname } = new URL(url);
    assert.ok(pathname.endsWith('/'));
    assert.match(read(`public${pathname}index.html`), /<h1/);
    // A host that answers every path with the game still ends up on the page.
    let to = '';
    runInNewContext(redirect, { location: { pathname, hash: '', replace: (next: string) => (to = next) } });
    assert.equal(to, `${pathname}index.html`);
  }
});
