/**
 * Renders the mockup pages to PNG in headless Chrome.
 *   node docs/review-mockups/render.mjs [filter]      (CHROME overrides the browser path)
 * Writes png/<page>--<device>.png. Every page is drawn for the Duo open and a phone, and the pages in
 * DESKTOP for a desktop window too.
 */
import { mkdirSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = new URL('.', import.meta.url);
const CHROME = process.env.CHROME ?? '/usr/bin/google-chrome-stable';
const filter = process.argv[2] ?? '';

const DEVICES = {
  duo: { viewport: { width: 951, height: 669 }, deviceScaleFactor: 2 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  'duo-closed': { viewport: { width: 466, height: 678 }, deviceScaleFactor: 2 },
};
/** Pages also drawn at desktop size, and at the Duo's closed size, by the start of their file name. */
const DESKTOP = ['04', '06', '07', '09'];
const DUO_CLOSED = ['04', '06'];

mkdirSync(new URL('png/', here), { recursive: true });
const pages = readdirSync(here)
  .filter((name) => /^\d\d-.*\.html$/.test(name) && name.includes(filter))
  .sort();
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
for (const [device, options] of Object.entries(DEVICES)) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  for (const name of pages) {
    const prefix = name.slice(0, 2);
    if (device === 'desktop' && !DESKTOP.includes(prefix)) continue;
    if (device === 'duo-closed' && !DUO_CLOSED.includes(prefix)) continue;
    await page.goto(new URL(name, here).href);
    await page.evaluate(() => document.fonts.ready);
    const out = fileURLToPath(new URL(`png/${name.replace('.html', '')}--${device}.png`, here));
    await page.screenshot({ path: out });
    const overflow = await page.evaluate(() => {
      const { innerWidth: w, innerHeight: h } = window;
      return [...document.querySelectorAll('.board, .dock, .topbar, .coach, .controls, .panel')]
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.left < -1 || rect.top < -1 || rect.right > w + 1 || rect.bottom > h + 1;
        })
        .map((element) => element.className);
    });
    console.log(`${device.padEnd(10)} ${name}${overflow.length ? `  OUT OF VIEW: ${overflow.join(', ')}` : ''}`);
  }
  await context.close();
}
await browser.close();
