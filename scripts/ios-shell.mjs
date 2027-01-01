/** Stands in for the native iOS shell, so the app bundle can run in a desktop browser. */
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { watchEngine } from './review-flows.mjs';

const CHROME = process.env.CHROME ?? '/usr/local/bin/google-chrome';

const device = (width, height, [top, right, bottom, left], extra = {}) => ({ viewport: { width, height }, insets: { top, right, bottom, left, ...extra } });
const rect = (x, y, width, height) => ({ x, y, width, height });
const hinge = (x, y, active = false) => ({ fold: { x, y, size: 40, active } });
const tablet = (width, height, top = 0) => ({ ...device(width, height, [top, 0, 20, 0]), tablet: true });
// The controls of an iPad window that does not fill the screen take this much of the top.
const CONTROLS = 44;

/** Sizes in points, with the safe areas, hinge and covered corners each device reports while the status bar is hidden. */
export const DEVICES = {
  iphone: device(402, 874, [62, 0, 34, 0]),
  'iphone-side': device(874, 402, [0, 62, 21, 62]),
  'duo-folded': device(466, 678, [0, 84, 34, 0], { occlusions: [rect(399.7, 29.3, 37, 37), rect(382, 0, 84, 82)] }),
  'duo-folded-side': device(678, 466, [0, 0, 34, 84], { occlusions: [rect(29.3, 29.3, 37, 37), rect(0, 0, 84, 82)] }),
  'duo-open': device(951, 669, [0, 0, 34, 0], hinge(475.5, 334.5)),
  'duo-book': device(951, 669, [0, 0, 34, 0], hinge(475.5, 334.5, true)),
  'duo-upright': device(669, 951, [0, 0, 34, 0], hinge(334.5, 475.5)),
  'duo-table': device(669, 951, [0, 0, 34, 0], hinge(334.5, 475.5, true)),
  ipad: tablet(1376, 1032),
  'ipad-upright': tablet(1032, 1376),
  'ipad-mini': tablet(744, 1133),
};

/** More iPad sizes and the windows Split View, Slide Over and Stage Manager make. */
export const WINDOWS = {
  'ipad-mini-side': tablet(1133, 744),
  'ipad-9.7': tablet(768, 1024),
  'ipad-9.7-side': tablet(1024, 768),
  'ipad-10.2': tablet(810, 1080),
  'ipad-10.2-side': tablet(1080, 810),
  'ipad-11': tablet(834, 1210),
  'ipad-11-side': tablet(1210, 834),
  'ipad-air': tablet(820, 1180),
  'ipad-air-side': tablet(1180, 820),
  'split-third': tablet(320, 1024),
  'split-half': tablet(678, 1024),
  'split-half-small': tablet(507, 768),
  'split-wide': tablet(981, 1024),
  'split-wide-small': tablet(694, 768),
  'slide-over': tablet(375, 980),
  'window-wide': tablet(960, 700, CONTROLS),
  'window-square': tablet(760, 720, CONTROLS),
  'window-tall': tablet(700, 1000, CONTROLS),
  'window-low': tablet(1200, 520, CONTROLS),
  'window-small': tablet(560, 500, CONTROLS),
  'window-least': tablet(320, 480, CONTROLS),
};

export async function serveApp(port) {
  const server = await preview({ configFile: 'vite.ios.config.ts', preview: { port }, logLevel: 'error' });
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const url = `http://localhost:${port}/`;
  const problems = [];

  async function open(device, { seed = null, stage = null, haptics, scale = 1, touch = false, tablet } = {}) {
    const { viewport, insets, tablet: pad = false } = DEVICES[device] ?? WINDOWS[device] ?? device;
    tablet ??= pad;
    haptics ??= !tablet;
    const context = await browser.newContext({ viewport, deviceScaleFactor: scale, hasTouch: touch, isMobile: touch });
    // Browsers ask for an icon that the app has no use for.
    await context.route('**/favicon.ico', (route) => route.fulfill({ status: 204 }));
    await context.addInitScript(watchEngine);
    await context.addInitScript(
      ({ saved, insets, haptics, tablet }) => {
        // The shell's store outlives a reload, as it does a relaunch.
        const kept = sessionStorage.getItem('shell');
        const store = kept ? JSON.parse(kept) : saved ? { 'chess.v1': saved } : {};
        window.__tinychessBoot = { store, insets, haptics, tablet };
        window.shellLog = [];
        window.webkit = {
          messageHandlers: {
            tinychess: {
              postMessage(message) {
                window.shellLog.push(message);
                if (message.t !== 'store') return;
                if (message.value === null) delete store[message.key];
                else store[message.key] = message.value;
                sessionStorage.setItem('shell', JSON.stringify(store));
              },
            },
          },
        };
      },
      { saved: seed ? JSON.stringify(seed) : null, insets, haptics, tablet },
    );
    if (stage) await context.addInitScript(stage);
    const page = await context.newPage();
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('request', (request) => {
      if (!request.url().startsWith(url) && !/^(blob|data):/.test(request.url())) problems.push(`outside request ${request.url()}`);
    });
    await page.goto(url);
    if (stage) {
      await page.waitForFunction(() => window.__staged, null, { timeout: 45_000 });
      const staged = await page.evaluate(() => window.__staged);
      if (staged !== 'ready') throw new Error(`${device}: ${staged}`);
    }
    return page;
  }

  return {
    open,
    browser,
    problems,
    close: async () => {
      await browser.close();
      await server.close();
    },
  };
}
