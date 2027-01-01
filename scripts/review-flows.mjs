/** Playwright helpers and flows for the coached review, shared by `npm run e2e` and `npm run smoke`. */
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { PATTERNS } from '../src/review/patterns.ts';
import { pacificDay } from '../src/lib/streak.ts';
import { sampleRecord } from './sample.ts';

export const DUO = { width: 951, height: 669 };
export const PHONE = { width: 390, height: 844 };

export function seedWith(...games) {
  return {
    rating: games[0].ratingAfter,
    games,
    streak: { count: 4, best: 4, lastDay: pacificDay(Date.now()) },
    sound: false,
  };
}

export const sampleSeed = () => seedWith(sampleRecord());

/** Counts engine workers and searches from inside the page. */
export function watchEngine() {
  const Native = window.Worker;
  const log = (window.engineLog = { live: 0, searches: 0 });
  window.Worker = class extends Native {
    constructor(...args) {
      super(...args);
      log.live++;
    }
    postMessage(message, ...rest) {
      if (typeof message === 'string' && message.startsWith('go')) log.searches++;
      super.postMessage(message, ...rest);
    }
    terminate() {
      log.live--;
      super.terminate();
    }
  };
}

export async function openPage(browser, url, viewport, seed, problems, options = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, ...options });
  await context.addInitScript(watchEngine);
  await context.addInitScript((value) => {
    if (value && !localStorage.getItem('chess.v1')) localStorage.setItem('chess.v1', JSON.stringify(value));
  }, seed);
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  await page.goto(url);
  return page;
}

export function driver(page, { touch = false, flipped = false } = {}) {
  const coach = page.getByTestId('coach');
  const control = (name) => page.locator('.controls').getByRole('button', { name });
  const point = async (square) => {
    const box = await page.locator('.board').boundingBox();
    let x = square.charCodeAt(0) - 97;
    let y = 8 - Number(square[1]);
    if (flipped) [x, y] = [7 - x, 7 - y];
    return [box.x + ((x + 0.5) * box.width) / 8, box.y + ((y + 0.5) * box.height) / 8];
  };
  const tap = async (square) => {
    const [x, y] = await point(square);
    if (touch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  };
  const press = (target) => (touch ? target.tap() : target.click());
  return {
    page,
    coach,
    control,
    tap,
    press,
    click: (name) => press(control(name)),
    move: async (uci) => {
      await tap(uci.slice(0, 2));
      await tap(uci.slice(2, 4));
    },
    drag: async (uci) => {
      await page.mouse.move(...(await point(uci.slice(0, 2))));
      await page.mouse.down();
      await page.mouse.move(...(await point(uci.slice(2, 4))), { steps: 8 });
      await page.mouse.up();
    },
    state: (name, timeout = 5000) => page.locator(`[data-testid=coach][data-state="${name}"]`).waitFor({ timeout }),
    label: () => page.getByTestId('state').textContent(),
    caption: () => page.locator('.caption').textContent(),
    headline: () => coach.locator('h2').first().textContent(),
    arrows: () =>
      page.locator('[data-arrow]').evaluateAll((all) => all.map((e) => `${e.dataset.style}:${e.dataset.arrow}`)),
    rings: () => page.locator('[data-ring]').evaluateAll((all) => all.map((e) => e.dataset.ring).sort()),
    marks: () => page.locator('[data-mark]').evaluateAll((all) => all.map((e) => `${e.dataset.mark}=${e.textContent}`)),
    trail: () => page.locator('.chips button').allTextContents(),
    current: () => page.locator('.trail [aria-current]').textContent(),
    line: () => page.locator('.trail').getAttribute('data-line'),
    pill: (n) => page.locator('.steps .pill').nth(n - 1),
    recap: () => press(page.locator('.steps .recap')),
    game: () => press(page.locator('.topbar .whole')),
    engineDone: () => page.locator('[data-testid=lines][data-done=true]').waitFor({ timeout: 8000 }),
    engine: () => page.evaluate(() => window.engineLog),
    saved: () => page.evaluate(() => JSON.parse(localStorage.getItem('chess.v1'))),
    open: async (index = 0) => {
      await press(page.locator('.history button').nth(index));
      await coach.waitFor();
    },
    /** Finishes the open lesson with presses alone. */
    skipLesson: async () => {
      for (let i = 0; i < 30; i++) {
        if ((await coach.getAttribute('data-state')) === 'result') return;
        const show = control('Show me');
        await press((await show.count()) ? show : page.locator('[data-main]'));
      }
      throw new Error('The lesson did not finish');
    },
  };
}

/** Any legal move in `fen` other than those given, preferring a quiet one. */
export function otherMove(fen, ...except) {
  const moves = new Chess(fen).moves({ verbose: true }).filter((m) => !m.promotion);
  const uci = (m) => m.from + m.to;
  const free = moves.filter((m) => !except.includes(uci(m)));
  return free.length ? uci(free.find((m) => !m.captured) ?? free[0]) : null;
}

/* ---------- Layout ---------- */

/**
 * Checks the layout criteria of section 18 for the state on screen. Returns where the fixed parts are.
 * `minBoard` replaces the least board size, for screens that give room to a device's safe areas.
 */
export async function checkLayout(page, label, minBoard) {
  await page.waitForTimeout(250);
  const r = await page.evaluate(() => {
    const { innerWidth: w, innerHeight: h } = window;
    const box = (e) => e.getBoundingClientRect();
    const visible = (e) => {
      const b = box(e);
      return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden';
    };
    const name = (e) => `${e.tagName.toLowerCase()}.${e.getAttribute('class') ?? ''} "${(e.getAttribute('aria-label') ?? e.textContent).trim().slice(0, 30)}"`;
    const parts = ['.board', '.dock', '.topbar', '.graph', '.coach', '.controls'].map((s) => document.querySelector(s)).filter((e) => e && visible(e));
    const clipped = [...parts, ...document.querySelectorAll('.topbar button, .controls button')]
      .filter((e) => {
        const b = box(e);
        return b.left < -1 || b.top < -1 || b.right > w + 1 || b.bottom > h + 1;
      })
      .map(name);
    const crossing = [...document.querySelectorAll('.review *')]
      .filter((e) => visible(e) && !e.closest('.chips li') && box(e).left < w / 2 - 1 && box(e).right > w / 2 + 1)
      .map(name);
    const card = document.querySelector('.coach');
    const c = box(card);
    const cut = [...card.querySelectorAll('*')]
      .filter((e) => visible(e) && !e.closest('.moves') && !(e instanceof SVGElement && e.tagName !== 'svg'))
      .filter((e) => {
        const b = box(e);
        return b.bottom > c.bottom + 1 || b.right > c.right + 1 || b.left < c.left - 1;
      })
      .map(name);
    const portrait = w <= h;
    const small = [...document.querySelectorAll('.review button')]
      // The graph's dots and the move list are the dense lists the app already had.
      .filter((e) => visible(e) && !e.closest('.graph, .moves'))
      .filter((e) => {
        const b = box(e);
        if (e.closest('.trail') || (portrait && e.closest('.lines'))) return b.width < 43.5 || b.height < 27.5;
        // Small controls carry an invisible margin that widens their target.
        const after = getComputedStyle(e, '::after');
        const grow = (a, z) => (after.content !== 'none' && after.position === 'absolute' ? -parseFloat(after[a]) - parseFloat(after[z]) : 0);
        const height = b.height + grow('top', 'bottom');
        const width = b.width + grow('left', 'right');
        if (e.closest('.topbar')) return height < 43.5 || width < 39.5;
        return Math.min(width, height) < 43.5;
      })
      .map((e) => `${name(e)} ${Math.round(box(e).width)}x${Math.round(box(e).height)}`);
    const spill = [...document.querySelectorAll('.controls button')].filter((e) => e.scrollWidth > e.clientWidth + 1).map(name);
    const lastPill = document.querySelector('.steps').lastElementChild;
    if (box(lastPill).right > box(document.querySelector('.whole')).left) spill.push('top bar');
    const fixed = Object.fromEntries(
      ['.board', '.dock', '.controls'].map((s) => {
        const b = box(document.querySelector(s));
        return [s, [b.x, b.y, b.width, b.height].map(Math.round).join(',')];
      }),
    );
    const caption = document.querySelector('.caption').textContent;
    const chips = document.querySelector('.chips');
    const now = chips.querySelector('[aria-current]');
    const inView = !now || !visible(chips) || (box(now).left >= box(chips).left - 1 && box(now).right <= box(chips).right + 1);
    return {
      w,
      h,
      clipped,
      crossing,
      cut: cut.slice(0, 5),
      small,
      spill,
      fixed,
      caption,
      inView,
      board: box(document.querySelector('.board')).width,
      scrolls: document.documentElement.scrollWidth > w || document.documentElement.scrollHeight > h,
      place: document.querySelector('.review').dataset.place,
    };
  });
  const low = r.w > r.h && r.h <= 540;
  assert.deepEqual(r.clipped, [], `${label}: clipped by the screen`);
  assert.equal(r.scrolls, false, `${label}: page scrolls`);
  assert.deepEqual(r.spill, [], `${label}: button label spills`);
  assert.ok(r.caption.length <= 110, `${label}: caption too long: ${r.caption}`);
  assert.ok(r.inView, `${label}: current chip out of view`);
  if (!low) {
    assert.deepEqual(r.cut, [], `${label}: text cut off by the card`);
    assert.deepEqual(r.small, [], `${label}: small buttons`);
  }
  const shown = r.board > 0;
  if (r.w === 951 && r.h === 669) assert.deepEqual(r.crossing, [], `${label}: crosses the fold`);
  const least = minBoard ?? (r.w === 951 && r.h === 669 ? 448 : { 390: 384, 466: 320, 844: 296 }[r.w]);
  if (least && (shown || (r.w === 951 && r.h === 669))) assert.ok(r.board >= least, `${label}: board ${r.board}`);
  return r.place === 'recap' ? null : r.fixed;
}

/** Walks every state of the sample review, checking the layout in each. */
export async function layoutTour(page, name, shot = async () => {}, minBoard) {
  const d = driver(page);
  let fixed = null;
  const check = async (state) => {
    const now = await checkLayout(page, `${name} ${state}`, minBoard);
    if (now) {
      fixed ??= now;
      assert.deepEqual(now, fixed, `${name} ${state}: the board, dock or controls moved`);
    }
    await shot(state);
  };
  await d.open();
  await d.state('reply');
  await check('question');
  await d.click('Hint');
  await check('hint');
  await d.move('d8e7');
  await d.state('weak');
  await check('weak-reply');
  await d.click('Try again');
  await d.move('d8d4');
  await d.state('punish');
  await check('found');
  await d.move('e5g4');
  await d.state('explore');
  await d.engineDone();
  await check('explore');
  await d.press(page.getByRole('button', { name: 'Back to the lesson' }));
  await d.click(/^Next/);
  await d.click(/^Next/);
  await check('cost');
  await d.click('Find a better move');
  await check('better');
  await d.click('Hint');
  await check('better-hint');
  await d.move('f3e5');
  await check('repeat');
  await d.move('d3d4');
  await d.state('fail');
  await page.waitForTimeout(500);
  await check('failed');
  await d.click('Try again');
  await d.move('e1g1');
  await d.state('result');
  await check('result');
  await d.move('a6a5');
  await d.engineDone();
  await check('explore-result');
  await d.press(page.getByRole('button', { name: 'Back to the lesson' }));
  for (const n of [2, 3]) {
    await d.press(d.pill(n));
    await check(`question-${n}`);
    await d.click('Hint');
    await check(`hint-${n}`);
    await d.click('Show me');
    await check(`shown-${n}`);
    while (!(await d.control('Find a better move').count())) await d.click(/^Next/);
    await check(`cost-${n}`);
    await d.click('Find a better move');
    await check(`better-${n}`);
    await d.click('Hint');
    await check(`better-hint-${n}`);
    await d.click('Show me');
    await check(`result-${n}`);
  }
  await d.press(d.pill(1));
  await check('revisited');
  await d.game();
  await d.engineDone();
  await check('game');
  await d.recap();
  await check('recap');
}

/* ---------- Behaviour ---------- */

async function assertHidden(d, words) {
  const text = await d.page.locator('.review').evaluate((e) => e.textContent);
  for (const word of words) assert.ok(!text.includes(word), `"${word}" gives the answer away`);
}

/** The acceptance criteria that can be checked in a browser, on the sample game. */
export async function reviewFlow(page, { touch = false, shot = async () => {} } = {}) {
  const d = driver(page, { touch });
  const portrait = page.viewportSize().width <= page.viewportSize().height;
  const snap = async (name) => {
    await page.waitForTimeout(450);
    await shot(name);
  };

  // 1, 2, 48: opens on question 1 with nothing given away.
  await d.open();
  await d.state('reply');
  assert.equal(await d.label(), 'Your turn · play Bruno’s move');
  assert.equal(await d.headline(), 'How did Bruno punish it?');
  assert.equal(await d.caption(), '7. Nxe5?? You took the pawn on e5. Bruno has one reply that punishes it.');
  assert.equal(await page.locator('.caption').getAttribute('aria-live'), 'polite');
  assert.equal(await page.locator('.board').getAttribute('aria-label'), 'Chess board, White at the bottom');
  assert.deepEqual(await d.trail(), ['7. Nxe5??', '7… ?']);
  assert.equal(await page.locator('.awaiting').count(), 1);
  await assertHidden(d, ['O-O', 'Qd4', PATTERNS.fork.name]);
  assert.deepEqual(await d.arrows(), ['made:played:f3e5']);
  assert.deepEqual(await d.rings(), []);

  // 28: the bar.
  assert.equal(await page.locator('.standing').textContent(), 'Bruno is winning−4.4');
  const share = await page.locator('.bar span').evaluate((e) => parseFloat(e.style.width));
  assert.ok(Math.abs(share - 16.4) < 0.3, `bar at ${share}`);
  await snap('01-question');

  // 41: one search when the lesson opens.
  await page.waitForTimeout(1800);
  assert.equal((await d.engine()).searches, 1);

  // 12: hints.
  await d.click('Hint');
  assert.equal(await page.getByTestId('hint').textContent(), 'Look for one move that attacks two things.');
  assert.deepEqual(await d.rings(), []);
  await d.click('Another hint');
  assert.equal(await page.getByTestId('hint').textContent(), 'It is a move with this queen.');
  assert.deepEqual(await d.rings(), ['nudge:d8']);
  assert.ok(await d.control('No more hints').isDisabled());
  assert.ok(await d.control('Show me').isEnabled());
  await d.state('reply');

  // 5: leaving and returning keeps the state.
  await d.press(d.pill(2));
  assert.equal(await d.headline(), 'Bruno missed the best reply. Can you find it?');
  await d.recap();
  await d.state('recap');
  await d.game();
  await d.state('game');
  await d.press(d.pill(1));
  assert.deepEqual(await d.rings(), ['nudge:d8']);

  // 8, 13: weak replies are refused and taken back.
  await d.move('c5f2');
  await d.state('weak');
  assert.equal(await d.label(), 'Not the strongest');
  await d.click('Try again');
  await d.state('reply');
  await d.move('d8e7');
  await d.state('weak');
  await d.tap('a4');
  await d.state('reply');

  // 9: the fork, drawn.
  await d.move('d8d4');
  await d.state('punish');
  assert.equal(await d.label(), 'Found it');
  assert.equal(await d.headline(), 'That’s the fork.');
  assert.deepEqual((await d.arrows()).sort(), ['made:played:d8d4', 'threat:played:d4e5', 'threat:played:d4f2']);
  assert.deepEqual(await d.rings(), ['played:e5', 'played:f2']);
  assert.deepEqual((await d.marks()).sort(), ['good:d4=✓', 'played:f2=#']);
  assert.match(await d.caption(), /knight on e5 and mate on f2/);
  await snap('02-found');

  // 15, 16, 18, 20, 23: exploring.
  const started = Date.now();
  await d.move('e5g4');
  await d.state('explore');
  await page.locator('[data-testid=verdict][data-grade]').waitFor({ state: 'attached', timeout: 3000 });
  const took = Date.now() - started;
  assert.ok(took < 1500, `verdict took ${took} ms`);
  await page.locator('[data-style=next]').waitFor({ timeout: 3000 });
  await d.engineDone();
  const grade = await page.getByTestId('verdict').getAttribute('data-grade');
  // Ng4 costs about five points here, close to the line between good and an inaccuracy.
  const shown = Number((await page.locator('.standing b').textContent()).replace('−', '-'));
  assert.notEqual(grade, 'best');
  if (shown <= -5.4) assert.notEqual(grade, 'good', `Ng4 at ${shown}`);
  console.log(`     8. Ng4 judged ${grade} at ${shown}`);
  // Nxg4 and Bxg4 are close; either takes the knight.
  assert.match((await d.arrows()).find((a) => a.startsWith('next')), /^next:played:(f6|c8)g4$/);
  const rows = page.locator('.lines button');
  assert.ok((await rows.count()) >= 2);
  const reply = await rows.first().locator('.move').textContent();
  assert.match(reply, /^[NB]xg4$/);
  assert.equal(await d.line(), 'yours');
  assert.equal(await d.current(), `8. Ng4${grade === 'good' ? '' : (await d.marks())[0].split('=')[1]}`);
  await snap('07-explore');

  assert.match(await d.control(/^Play/).textContent(), new RegExp(`8… ${reply}`));
  const before = (await d.engine()).searches;
  await d.click(/^Play/);
  assert.equal(await d.current(), `8… ${reply}`);
  await d.engineDone();
  assert.match((await d.arrows()).find((a) => a.startsWith('next')), /^next:best:/);
  await d.click('Back one move');
  assert.equal(await page.getByTestId('lines').getAttribute('data-done'), 'true');
  await page.waitForTimeout(300);
  assert.equal((await d.engine()).searches, before + 1);
  await d.press(page.getByRole('button', { name: 'Back to the lesson' }));
  await d.state('punish');
  assert.equal(await d.line(), 'played');
  assert.equal(await d.current(), '7… Qd4');

  // A plainly bad move is called out.
  await d.move('d1g4');
  await page.locator('[data-testid=verdict][data-grade=blunder]').waitFor({ state: 'attached', timeout: 3000 });
  assert.match(await page.getByTestId('verdict').textContent(), /loses the queen|allows mate|loses a lot of material/);
  await d.press(page.getByRole('button', { name: 'Back to the lesson' }));

  // 17, 42: following the line, without searching.
  const quiet = (await d.engine()).searches;
  await d.move('d1e2');
  assert.equal(await d.line(), 'played');
  assert.equal(await d.current(), '8. Qe2');
  await d.click(/^Next/);
  assert.equal(await d.label(), 'What it cost');
  assert.equal(await d.headline(), 'A knight for a pawn.');
  assert.equal(await page.locator('.swing').textContent(), '−3');
  await snap('03-cost');
  assert.equal((await d.engine()).searches, quiet);

  // 10: question 2.
  await d.click('Find a better move');
  await d.state('better');
  assert.equal(await d.headline(), 'Find a better move than Nxe5.');
  assert.match(await d.coach.textContent(), /More than one move works here/);
  await assertHidden(d, ['O-O', PATTERNS.fork.name]);
  assert.deepEqual(await d.arrows(), ['ghost:played:f3e5']);
  if (touch) await d.move('f3e5');
  else await d.drag('f3e5');
  await page.getByText('That is the move you played.').waitFor();
  await d.state('better');
  await page.waitForTimeout(100);
  assert.equal(await page.locator('[data-square=f3]').getAttribute('data-piece'), 'wn');
  await d.click('Hint');
  await snap('04-better');

  const t0 = Date.now();
  await d.move('d3d4');
  await d.state('fail');
  assert.ok(Date.now() - t0 < 1500);
  assert.equal(await d.label(), 'Not this one');
  assert.deepEqual(await d.arrows(), ['late:played:e5d4']);
  assert.deepEqual(await d.marks(), ['try:d4=?']);
  await page.waitForTimeout(300);
  await snap('05-failed');
  await d.click('See the line');
  await d.state('explore');
  const seen = await d.trail();
  assert.match(seen[0], /^7\. d4\?\??$/);
  assert.equal(seen[1], '7… exd4');
  await d.press(page.getByRole('button', { name: 'Back to the lesson' }));
  await d.state('better');
  await d.move('d3d4');
  await d.state('fail');
  assert.match(await d.control('Show me').getAttribute('class'), /cream/);
  await d.tap('h5');
  await d.state('better');

  await d.move('c1e3');
  await d.state('result');
  assert.match(await d.label(), /^(Good move|You found it)$/);

  // 45: saved.
  const saved = (await d.saved()).games[0].lessons[0];
  assert.equal(saved.reply, 'helped');
  assert.equal(saved.better, 'helped');
  assert.equal(saved.tries, 6);
  assert.equal(saved.hints, 3);

  // Doing it again keeps the first result.
  await d.press(d.pill(2));
  await d.press(d.pill(1));
  await d.press(d.coach.getByRole('button', { name: 'Try again' }));
  await d.move('d8d4');
  await d.click(/^Next/);
  await d.click(/^Next/);
  await d.click('Find a better move');
  await d.move('e1g1');
  await d.state('result');
  assert.equal(await d.label(), 'You found it');
  assert.deepEqual((await d.saved()).games[0].lessons[0], saved);

  // 26, 27, 29: the result.
  const card = await d.coach.textContent();
  for (const words of ['Fork', 'Seeing their threats', 'One move attacked two things', 'Before you move, ask where their queen', 'Played in 4 seconds']) {
    assert.ok(card.includes(words), words);
  }
  assert.match(await page.getByTestId('compare-played').textContent(), /Down a knight for a pawn/);
  assert.match(await page.getByTestId('compare-better').textContent(), /Even game/);
  await snap('06-result');

  // 19, 21, 22: stepping and switching.
  await d.click('Forward one move');
  assert.equal(await d.current(), '7… Bd6');
  await d.click('Back one move');
  assert.equal(await d.current(), '7. O-O');
  await d.click('Back to move 7');
  assert.equal(await d.current(), 'Move 7');
  assert.ok(await d.control('Back one move').isDisabled());
  await d.press(page.locator('.chips button').nth(2));
  assert.equal(await d.current(), '8. Nbd2');
  await d.click('Forward one move');
  await d.state('explore');
  await d.press(page.getByRole('button', { name: 'Back to the lesson' }));
  assert.equal(await d.current(), '8. Nbd2');
  await d.press(page.getByTestId('compare-played'));
  assert.equal(await d.current(), '7. Nxe5??');
  await d.press(page.locator('.trail .anchor'));
  assert.equal(await d.current(), 'Move 7');
  await d.press(page.getByTestId('compare-better'));
  assert.equal(await d.current(), '7. O-O');

  // Turning the device keeps the place.
  const size = page.viewportSize();
  await page.setViewportSize({ width: size.height, height: size.width });
  assert.equal(await d.current(), '7. O-O');
  await d.state('result');
  await page.setViewportSize(size);

  // 3, 4: the rest by presses alone.
  await d.click('Next mistake');
  await d.skipLesson();
  assert.match(await d.coach.textContent(), /Removed the guard/);
  await d.click('Next mistake');
  await d.skipLesson();
  await d.click('Recap');
  await d.state('recap');

  // 30, 46: the recap.
  assert.match(await d.coach.textContent(), /You found 1 of the 3 better moves yourself\./);
  assert.deepEqual(await page.locator('.lessons .title').allTextContents(), ['Fork', 'Removed the guard', 'Removed the guard']);
  assert.deepEqual(await page.locator('.outcome-pill').allTextContents(), ['With a hint', 'Shown', 'Shown']);
  assert.match(await page.getByTestId('focus').textContent(), /check what it protects.*Removed the guard came up twice today/);
  assert.match(await page.getByTestId('streak').textContent(), /4-day streak/);
  assert.ok((await d.saved()).games[0].reviewed > 0);
  await snap('10-recap');
  await d.press(page.locator('.lessons button').nth(1));
  await d.state('result');

  // The full game.
  await d.game();
  await d.state('game');
  assert.match(await d.caption(), /^9\. Be3\?! Mistake 2\./);
  await d.click('Next');
  await d.engineDone();
  assert.match(await d.caption(), /^9… Qxb2 Bruno takes the pawn/);
  await snap('09-game');
  await d.move('h2h3');
  await d.state('explore');
  await d.press(page.getByRole('button', { name: 'Back to the game' }));
  assert.equal(await d.current(), '9… Qxb2');
  await d.click('Play');
  await d.control('Pause').waitFor();
  await d.click('Pause');
  await d.engineDone();
  await d.press(page.locator('.lines button').first());
  await d.state('explore');
  await d.press(page.getByRole('button', { name: 'Back to the game' }));
  if (portrait) {
    await d.press(page.locator('.chips button', { hasText: '9. Be3' }));
    await d.press(page.getByRole('button', { name: 'Open lesson 2' }));
  } else {
    await d.press(page.getByRole('button', { name: 'Open lesson 2' }));
  }
  await d.state('result');

  // 43.
  assert.equal((await d.engine()).live, 1);

  // 45: after a reload the finished lesson opens on its result.
  await page.reload();
  await d.open();
  await d.state('result');
  await d.coach.getByRole('button', { name: 'Try again' }).waitFor();
  await d.press(page.getByRole('button', { name: 'Close the review' }));
  await page.locator('.setup').waitFor();
}

/** Keys, and ten quick steps while a search runs. */
export async function keyboardFlow(page) {
  const d = driver(page);
  await d.open();
  await d.state('reply');
  await page.keyboard.press('h');
  await page.getByTestId('hint').waitFor();
  await page.keyboard.press('s');
  await d.state('punish');
  await page.keyboard.press('ArrowRight');
  assert.equal(await d.current(), '8. Qe2');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await d.current(), '7… Qd4');
  await page.keyboard.press('Home');
  assert.equal(await d.current(), 'Move 7');
  await d.move('d3d4');
  await d.state('explore');
  await page.keyboard.press('Escape');
  await d.state('punish');
  for (let i = 0; i < 5; i++) await page.keyboard.press(' ');
  await d.state('better');
  await d.move('d3d4');
  await d.state('fail');
  await page.keyboard.press('Backspace');
  await d.state('better');
  await page.keyboard.press('s');
  await page.keyboard.press('Enter');
  assert.match(await d.caption(), /^9\. Be3/);
  await page.keyboard.press('3');
  assert.match(await d.caption(), /^23\. Bb6/);
  await page.keyboard.press('r');
  await d.state('recap');
  await page.keyboard.press('g');
  await d.state('game');
  await page.keyboard.press('Home');

  // 39: ten presses in two seconds.
  await d.click('Next');
  await page.waitForTimeout(200);
  const times = await page.evaluate(async () => {
    const next = [...document.querySelectorAll('.controls button')].at(-1);
    const out = [];
    for (let i = 0; i < 10; i++) {
      const was = document.querySelector('.caption').textContent;
      const t = performance.now();
      next.click();
      await new Promise(requestAnimationFrame);
      if (document.querySelector('.caption').textContent === was) return null;
      out.push(performance.now() - t);
      await new Promise((r) => setTimeout(r, 150));
    }
    return out;
  });
  assert.ok(times, 'every press moved the board');
  assert.ok(Math.max(...times) < 100, `slowest step ${Math.max(...times)} ms`);
  assert.equal(await d.current(), '6. d3');
}

/** A swipe on the caption steps through a line. */
export async function swipe(page, dx) {
  await page.locator('.caption').evaluate((target, dx) => {
    const b = target.getBoundingClientRect();
    const fire = (type, x) =>
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', clientX: x, clientY: b.top + 10, isPrimary: true }));
    fire('pointerdown', b.left + 150);
    fire('pointerup', b.left + 150 + dx);
  }, dx);
}
