/**
 * Renders the App Store screenshots from the iOS bundle.
 * Usage: npm run build:ios && npm run assets:store [-- iphone-6.3|ipad-13] [shot name ...]
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { serveApp } from './ios-shell.mjs';
import { stageScript } from './ios-stage.mjs';

const GREEN = ['#5f8a55', '#1f3324'];
const SHOTS = [
  { name: '01-cost', scene: 'cost', title: 'Learn from your<br>own mistakes', sub: 'A coach after every game', bg: GREEN },
  { name: '02-lesson', scene: 'lesson', title: 'Find the answer<br>yourself', sub: 'Your coach asks before it tells', bg: ['#b0693f', '#3d2218'] },
  { name: '03-result', scene: 'result', title: 'Take one habit<br>into your next game', sub: 'Plain words for what went wrong', bg: ['#3f7a94', '#162b36'] },
  { name: '04-game', scene: 'game', title: 'Opponents who<br>play like people', sub: 'Ten-minute games at any rating', bg: ['#9a8238', '#2f2915'] },
  { name: '05-explore', scene: 'explore', title: 'Try any move', sub: 'See what would have happened', bg: ['#6d6396', '#221f33'] },
  { name: '06-recap', scene: 'recap', title: 'Know what to<br>work on next', sub: 'Fully offline. No account, no ads.', bg: GREEN },
  { name: '07-home', scene: 'home', title: 'Watch your<br>rating grow', sub: 'Pick an opponent from 600 to 2800', bg: ['#4c7f70', '#17302a'] },
];

// The output sizes match app-store/metadata.json. `screen` is the size the app is captured at.
const DEVICES = {
  'iphone-6.3': { width: 402, height: 874, scale: 3, screen: [390, 790], top: 22, head: 176, font: 37, sub: 18, frame: 0.84, radius: 30, bezel: 7 },
  'ipad-13': { width: 1376, height: 1032, scale: 2, screen: [1120, 800], top: 0, head: 190, font: 68, sub: 32, frame: 0.98, radius: 28, bezel: 12 },
};

const args = process.argv.slice(2);
const devices = Object.keys(DEVICES).filter((d) => !args.some((a) => DEVICES[a]) || args.includes(d));
const only = args.filter((a) => !DEVICES[a]);
const shots = SHOTS.filter((s) => !only.length || only.includes(s.name));
const font = readFileSync('node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2').toString('base64');

function frame(d, s, png) {
  const wide = d.width > d.height;
  const w = Math.round(d.screen[0] * d.frame);
  const h = Math.round(d.screen[1] * d.frame);
  const tile = wide ? 96 : 50;
  return `<style>
@font-face{font-family:G;font-weight:100 900;src:url(data:font/woff2;base64,${font})}
body{margin:0;width:${d.width}px;height:${d.height}px;overflow:hidden;color:#fbf6e6;text-align:center;font-family:G;
background:linear-gradient(175deg,${s.bg[0]},${s.bg[1]} 90%);position:relative}
body::before{content:'';position:absolute;inset:0;background:repeating-conic-gradient(rgb(255 255 255/.05) 0 25%,transparent 0 50%) 0 0/${tile * 2}px ${tile * 2}px;
mask-image:linear-gradient(#000,transparent 60%)}
header{position:relative;height:${d.head}px;display:flex;flex-direction:column;justify-content:center;gap:${wide ? 12 : 10}px;padding:0 16px}
h1{margin:0;font-weight:700;font-size:${d.font}px;line-height:1.06;letter-spacing:-.025em;text-shadow:0 2px 18px rgb(0 0 0/.25)}
p{margin:0;font-weight:500;font-size:${d.sub}px;line-height:1.25;color:rgb(251 246 230/.86)}
img{position:relative;display:block;margin:${d.bezel}px auto 0;width:${w}px;height:${h}px;border-radius:${d.radius}px;
box-shadow:0 0 0 ${d.bezel}px #0c110d,0 0 0 ${d.bezel + 2}px rgb(255 255 255/.28),0 24px 60px rgb(0 0 0/.55)}
</style><header><h1>${wide ? s.title.replace('<br>', ' ') : s.title}</h1><p>${s.sub}</p></header><img src="data:image/png;base64,${png.toString('base64')}">`;
}

const app = await serveApp(4192);
try {
  for (const id of devices) {
    const d = DEVICES[id];
    const out = `app-store/screenshots/${id}`;
    mkdirSync(out, { recursive: true });
    const device = { viewport: { width: d.screen[0], height: d.screen[1] }, insets: { top: d.top, right: 0, bottom: d.top, left: 0 } };
    const sheet = await app.browser.newPage({ viewport: { width: d.width, height: d.height }, deviceScaleFactor: d.scale });
    for (const s of shots) {
      const page = await app.open(device, { stage: stageScript(s.scene), scale: d.scale, touch: true, haptics: d.width < d.height });
      const png = await page.screenshot();
      await page.context().close();
      await sheet.setContent(frame(d, s, png));
      await sheet.evaluate(() => document.fonts.ready);
      await sheet.screenshot({ path: `${out}/${s.name}.jpg`, type: 'jpeg', quality: 90 });
      console.log(id, s.name);
    }
    await sheet.close();
  }
  if (app.problems.length) throw new Error(app.problems.join('\n'));
} finally {
  await app.close();
}
