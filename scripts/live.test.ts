import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chess } from 'chess.js';
import { Engine, type PvLine, type SearchRequest, type SearchResult, type Transport } from '../src/engine/engine.ts';
import { START_FEN, toUci } from '../src/lib/chess.ts';
import type { LessonResult } from '../src/lib/types.ts';
import { LIVE_DEBOUNCE_MS, UPDATE_MS, VERDICT_MS } from '../src/review/config.ts';
import * as N from '../src/review/lines.ts';
import { LiveSearch, steady } from '../src/review/live.ts';
import { Session } from '../src/review/session.ts';
import { viewOf } from '../src/review/view.ts';
import { captionText } from '../src/review/walkthrough.ts';
import { cp, sampleRecord } from './sample.ts';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function fenAfter(moves: string[]) {
  const chess = new Chess();
  for (const uci of moves) chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return chess;
}

/** A stand-in engine that answers with the first legal moves after `ms`. */
function fakeEngine({ ms = 20, score = (_: string[]): number => 0, prefer = {} as Record<string, string> } = {}) {
  const searches: SearchRequest[] = [];
  let failing = false;
  const engine = {
    searches,
    fail: (on: boolean) => void (failing = on),
    search(request: SearchRequest): Promise<SearchResult> {
      searches.push(request);
      if (failing) return Promise.reject(new Error('down'));
      const legal = fenAfter(request.moves).moves({ verbose: true }).map(toUci);
      const first = prefer[request.moves.at(-1) ?? ''];
      const ordered = first ? [first, ...legal.filter((m) => m !== first)] : legal;
      const lines = (depth: number): PvLine[] =>
        ordered.slice(0, request.multiPv ?? 1).map((m, i) => ({ depth, cp: score(request.moves) - i * 10, mate: null, pv: [m] }));
      return new Promise((resolve) => {
        const timers = [4, 8, 10, 12].map((d, i) => setTimeout(() => request.onLines?.(lines(d)), (ms * (i + 1)) / 5));
        const done = setTimeout(() => resolve({ best: ordered[0], lines: lines(16) }), ms);
        request.signal?.addEventListener('abort', () => {
          [...timers, done].forEach(clearTimeout);
          resolve({ best: ordered[0], lines: lines(4), stopped: true });
        });
      });
    },
  };
  return engine;
}

const at = (...path: string[]) => ({ fen: fenAfter(path).fen(), path });

test('the latest position wins and quick steps start one search', async () => {
  const engine = fakeEngine({ ms: 60 });
  const live = new LiveSearch(engine, 'w');
  live.watch(at('e2e4'));
  live.watch(at('d2d4'));
  live.watch(at('c2c4'));
  await wait(LIVE_DEBOUNCE_MS + 20);
  assert.deepEqual(engine.searches.map((s) => s.moves[0]), ['c2c4']);
  live.watch(at('g1f3'), 0);
  assert.equal(engine.searches[0].signal!.aborted, true);
  await wait(100);
  assert.equal(live.finished(at('c2c4').fen), undefined);
  assert.equal(live.finished(at('g1f3').fen)!.lines.length, 3);
  // Scores come back from Tido's side.
  assert.equal(live.get(at('g1f3').fen)!.lines[1].score.cp, 10);

  live.watch(null);
  live.watch(at('g1f3'));
  assert.equal(live.busy, false);
  assert.equal(engine.searches.length, 2);
});

test('screen updates are throttled', async () => {
  const engine = fakeEngine({ ms: 500 });
  const live = new LiveSearch(engine, 'w');
  const times: number[] = [];
  live.subscribe(() => times.push(Date.now()));
  live.watch(at(), 0);
  await wait(560);
  assert.ok(times.length >= 2);
  for (let i = 1; i < times.length - 1; i++) assert.ok(times[i] - times[i - 1] >= UPDATE_MS - 5);
  assert.equal(live.get(START_FEN)!.done, true);
});

test('a slow search gives a verdict after the time limit', async () => {
  const slow = {
    search: (r: SearchRequest) => {
      r.onLines?.([{ depth: 6, cp: 0, mate: null, pv: ['e2e4'] }]);
      return new Promise<SearchResult>(() => {});
    },
  };
  const live = new LiveSearch(slow, 'w');
  live.watch(at(), 0);
  assert.equal(live.get(START_FEN)!.ready, false);
  await wait(VERDICT_MS + 50);
  assert.equal(live.get(START_FEN)!.ready, true);
  live.dispose();
});

test('hiding the page stops the search and showing it resumes', async () => {
  const engine = fakeEngine({ ms: 50 });
  const live = new LiveSearch(engine, 'w');
  live.watch(at(), 0);
  live.pause(true);
  assert.equal(live.busy, false);
  live.watch(at('e2e4'), 0);
  assert.equal(engine.searches.length, 1);
  live.pause(false);
  await wait(LIVE_DEBOUNCE_MS + 100);
  assert.ok(live.finished(at('e2e4').fen));
});

test('a failed engine can be tried again', async (t) => {
  t.mock.method(console, 'error', () => {});
  const engine = fakeEngine();
  const live = new LiveSearch(engine, 'w');
  engine.fail(true);
  live.watch(at(), 0);
  await wait(10);
  assert.equal(live.failed, true);
  engine.fail(false);
  live.retry();
  await wait(50);
  assert.equal(live.failed, false);
  assert.ok(live.finished(START_FEN));
});

test('rows keep their order while a search runs', () => {
  const row = (m: string) => ({ score: cp(0), pv: [m] });
  const rows = steady(['a', 'b', 'c'], [row('c'), row('a'), row('d')]);
  assert.deepEqual(rows.map((r) => r.pv[0]), ['a', 'd', 'c']);
});

test('the engine streams each completed depth and honours cancellation', async () => {
  let handler: (line: string) => void = () => {};
  const sent: string[] = [];
  const transport: Transport = {
    post(command) {
      sent.push(command);
      const say = (...lines: string[]) => queueMicrotask(() => lines.forEach((l) => handler(l)));
      if (command === 'uci') say('uciok');
      if (command === 'isready') say('readyok');
      if (command.startsWith('go')) {
        say(
          'info depth 1 seldepth 1 multipv 1 score cp 20 nodes 9 pv e2e4',
          'info depth 1 seldepth 1 multipv 2 score cp 10 nodes 9 pv d2d4',
          'info depth 2 seldepth 2 multipv 1 score cp 25 nodes 20 pv e2e4 e7e5',
          'info depth 2 seldepth 2 multipv 2 score cp 12 nodes 20 pv d2d4 d7d5',
          'bestmove e2e4',
        );
      }
    },
    onLine: (h) => void (handler = h),
    onError: () => {},
    terminate: () => {},
  };
  const engine = new Engine(() => transport);
  const depths: number[] = [];
  const result = await engine.search({ moves: [], limit: { depth: 2 }, multiPv: 2, onLines: (l) => depths.push(l[0].depth) });
  assert.deepEqual(depths, [1, 2]);
  assert.equal(result.best, 'e2e4');
  const abort = new AbortController();
  abort.abort();
  const skipped = await engine.search({ moves: [], limit: { depth: 2 }, signal: abort.signal });
  assert.equal(skipped.stopped, true);
  assert.equal(sent.filter((c) => c.startsWith('go')).length, 1);
});

function session(engine = fakeEngine()) {
  const results: [number, LessonResult][] = [];
  const sounds: string[] = [];
  let reviewed = 0;
  const s = new Session(sampleRecord(), engine, {
    sound: (x) => sounds.push(x),
    onResult: (i, r) => results.push([i, r]),
    onReviewed: () => reviewed++,
  });
  s.start();
  return { s, engine, results, sounds, reviewed: () => reviewed };
}

test('a lesson searches once on opening and never while stepping through stored lines', async () => {
  const { s, engine, results, sounds, reviewed } = session();
  await wait(40);
  assert.equal(engine.searches.length, 1);
  assert.equal(viewOf(s).drawing.arrows.length, 1);
  assert.equal(viewOf(s).awaiting, true);

  s.play('d8d4');
  assert.ok(sounds.includes('found'));
  const drawn = viewOf(s).drawing;
  assert.deepEqual(drawn.rings.map((r) => r.square).sort(), ['e5', 'f2']);
  assert.ok(drawn.marks.some((m) => m.square === 'f2' && m.text === '#'));
  s.forward();
  s.back();
  s.reset();
  s.seek(4);
  s.toBetter();
  s.showMe();
  s.forward();
  s.choose('played');
  s.forward();
  await wait(LIVE_DEBOUNCE_MS + 30);
  assert.equal(engine.searches.length, 1);
  assert.equal(results[0][1].reply, 'clean');
  assert.equal(results[0][1].better, 'shown');

  // Past the end of the line the engine carries on.
  s.seek(4);
  s.forward();
  await wait(40);
  assert.equal(N.exploring(s.nav), true);
  s.comeBack();
  assert.equal(s.nav.at, 4);

  for (const index of [1, 2]) {
    s.go({ kind: 'lesson', index });
    s.showMe();
    s.toBetter();
    s.showMe();
  }
  s.nextLesson();
  await wait(5);
  assert.equal(s.state.place.kind, 'recap');
  assert.equal(reviewed(), 1);
  assert.equal(s.live.busy, false);
  s.close();
});

test('a tried move is checked by the engine and exploring judges moves', async () => {
  const engine = fakeEngine({ score: (m) => (m.at(-1) === 'd3d4' ? 200 : 0), prefer: { d3d4: 'e5d4' } });
  const { s, sounds } = session(engine);
  s.showMe();
  s.toBetter();
  s.play('d3d4');
  assert.match(captionText(viewOf(s).caption), /Checking your move/);
  assert.equal(viewOf(s).interactive, false);
  await wait(40);
  assert.equal(s.lesson!.state.attempt!.outcome, 'fail');
  assert.ok(sounds.includes('miss'));
  assert.equal(viewOf(s).drawing.arrows[0].from, 'e5');
  s.seeLine();
  await wait(LIVE_DEBOUNCE_MS + 50);
  assert.equal(s.verdict(s.nav.line, 1)!.grade, 'blunder');
  assert.ok(s.engineMove());
  s.playEngine();
  assert.equal(s.nav.at, 3);
  s.comeBack();
  assert.equal(s.lesson!.state.phase, 'better');
  s.close();
});

test('lessons keep their state, and autoplay searches nothing', async () => {
  const { s, engine } = session();
  s.hint();
  s.go({ kind: 'lesson', index: 1 });
  s.go({ kind: 'lesson', index: 0 });
  assert.equal(s.lesson!.state.reply.hints, 1);
  s.go({ kind: 'game' });
  assert.equal(s.nav.at, 13);
  const before = engine.searches.length;
  s.toggleAutoplay();
  await wait(LIVE_DEBOUNCE_MS + 50);
  assert.equal(engine.searches.length, before);
  s.toggleAutoplay();
  await wait(LIVE_DEBOUNCE_MS + 50);
  assert.equal(engine.searches.length, before + 1);
  s.close();
});
