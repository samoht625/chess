/**
 * Puts the iOS bundle on a chosen screen with sample games, for screenshots.
 * The script runs before the app starts and is never part of the bundle.
 * Usage: node scripts/ios-stage.mjs <scene> > stage.js
 */
import { pathToFileURL } from 'node:url';
import { gameFrom, sampleRecord } from './sample.ts';

export const SCENES = ['home', 'settings', 'game', 'lesson', 'cost', 'better', 'result', 'explore', 'recap', 'win'];

const DAY = 86_400_000;
// Morphy's Opera Game, one move before mate.
const OPERA = 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8'.split(' ');

function history(now) {
  const game = sampleRecord(now - 3_600_000);
  const steps = [16, -14, 15, 17, -12, 0, 16, 14, -15, 18, 15, -13, 16, 17];
  let rating = game.ratingBefore;
  const older = steps.map((step, i) => {
    const after = rating;
    rating -= step;
    return {
      ...game,
      id: `older-${i}`,
      date: now - (i + 1) * 0.8 * DAY,
      color: i % 2 ? 'w' : 'b',
      elo: 1100 + ((i * 3) % 4) * 50,
      outcome: step > 0 ? 'win' : step < 0 ? 'loss' : 'draw',
      reason: 'resignation',
      ratingBefore: rating,
      ratingAfter: after,
      // A believable history: now and then the same kind of mistake.
      review: { ...game.review, moments: i % 4 === 1 ? game.review.moments.slice(0, 1) : i % 4 === 3 ? game.review.moments.slice(1, 2) : [] },
    };
  });
  return [game, ...older];
}

const active = (moves, clocks, extra = {}) => ({ id: 'staged', color: 'w', elo: 1250, opponent: sampleRecord().opponent, moves, clocks, ...extra });

export function seedFor(scene, now = Date.now()) {
  const games = history(now);
  const d = new Date(now);
  const two = (n) => String(n).padStart(2, '0');
  const seed = {
    rating: games[0].ratingAfter,
    games,
    streak: { count: 6, best: 9, lastDay: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` },
    sound: false,
    side: 'w',
  };
  if (scene === 'settings') seed.sound = true;
  if (scene === 'game') seed.active = active(games[0].moves.slice(0, 12), { w: 512_000, b: 487_000 });
  if (scene === 'win') seed.active = active(gameFrom(OPERA), { w: 341_000, b: 298_000 });
  return seed;
}

/** Runs in the page. Sets `window.__staged` to 'ready' or to what went wrong. */
async function drive(scene, answers) {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const find = async (what, test = () => document.querySelector(what)) => {
    for (let i = 0; i < 300; i++) {
      const found = test();
      if (found) return found;
      await sleep(100);
    }
    throw new Error(`missing ${what}`);
  };
  const press = async (what, test) => {
    (await find(what, test)).click();
    await sleep(150);
  };
  const control = (label) =>
    press(label, () => [...document.querySelectorAll('.controls button')].find((b) => !b.disabled && b.textContent.trim().startsWith(label)));
  const state = (name) => find(`[data-testid=coach][data-state="${name}"]`);
  const tap = async (square) => {
    const board = await find('.board');
    const box = board.getBoundingClientRect();
    const at = {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      clientX: box.left + ((square.charCodeAt(0) - 97 + 0.5) * box.width) / 8,
      clientY: box.top + ((8 - Number(square[1]) + 0.5) * box.height) / 8,
    };
    board.dispatchEvent(new PointerEvent('pointerdown', at));
    await sleep(30);
    board.dispatchEvent(new PointerEvent('pointerup', at));
    await sleep(80);
  };
  const move = async (uci) => {
    await tap(uci.slice(0, 2));
    await tap(uci.slice(2, 4));
  };
  // A made-up pointer cannot be captured.
  Element.prototype.setPointerCapture = () => {};

  const order = ['lesson', 'cost', 'better', 'result', 'explore'];
  try {
    await find('.screen');
    if (scene === 'settings') {
      await press('.open-settings');
      await find('.settings[open]');
    } else if (scene === 'game') {
      await find('.game');
      await tap('f3');
    } else if (scene === 'win') {
      await find('.game');
      await move('d1d8');
      await find('.game-over');
      await sleep(1500);
    } else if (scene !== 'home') {
      await press('.history button');
      await state('reply');
      const reach = order.indexOf(scene);
      if (scene === 'recap') {
        for (const [i, { reply, better }] of answers.entries()) {
          for (let n = 0; n < 30 && !document.querySelector('[data-state="result"]'); n++) {
            const now = document.querySelector('[data-testid=coach]').dataset.state;
            // Solve the first two lessons and have the last one shown.
            if (i < 2 && (now === 'reply' || now === 'better')) {
              await move(now === 'reply' ? reply : better);
              await find('an answer', () => document.querySelector('[data-testid=coach]').dataset.state !== now);
              continue;
            }
            const buttons = [...document.querySelectorAll('.controls button')];
            (buttons.find((b) => b.textContent.includes('Show me')) ?? document.querySelector('[data-main]')).click();
            await sleep(60);
          }
          await press('[data-main]');
        }
        await find('[data-place=recap]');
      } else if (reach === 0) {
        await control('Hint');
      } else {
        await move('d8d4');
        await state('punish');
        await control('Next');
        await control('Next');
        if (reach >= 2) {
          await control('Find a better move');
          await state('better');
        }
        if (reach === 2) await control('Hint');
        if (reach >= 3) {
          await move('e1g1');
          await state('result');
        }
        if (reach === 4) {
          await press('[aria-label="Back one move"]');
          await move('b1c3');
          await state('explore');
          await find('[data-testid=lines][data-done=true]');
        }
      }
    }
    await document.fonts.ready;
    await sleep(900);
    window.__staged = 'ready';
  } catch (error) {
    window.__staged = `failed: ${error.message}`;
  }
}

/** A script that fills the shell's store and walks to `scene`. */
export function stageScript(scene) {
  if (!SCENES.includes(scene)) throw new Error(`Unknown scene ${scene}. Try one of ${SCENES.join(', ')}`);
  const seed = seedFor(scene);
  const saved = JSON.stringify(JSON.stringify(seed));
  const answers = seed.games[0].review.moments.map((m) => ({ reply: m.refutationLine[0], better: m.bestLine[0] }));
  return `window.__tinychessBoot.store = { 'chess.v1': ${saved} };\n(${drive})(${JSON.stringify(scene)}, ${JSON.stringify(answers)});\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(stageScript(process.argv[2] ?? 'home'));
