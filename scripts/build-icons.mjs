/**
 * Renders the iOS app icon and launch logo from ios/icon.svg in headless Chrome.
 * Usage: node scripts/build-icons.mjs   (CHROME overrides the browser path)
 *
 * The icon is the whole SVG, flattened to RGB because the App Store rejects alpha.
 * The launch logo is the same SVG without its #background group, cropped to the
 * viewBox in the root's data-logo-viewbox attribute, on transparency at @3x.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { chromium } from 'playwright-core';

const CHROME = process.env.CHROME ?? '/usr/local/bin/google-chrome';
const ASSETS = new URL('../ios/TinyChess/Assets.xcassets/', import.meta.url);
const ICON_SIZE = 1024;
const LOGO_POINTS = 144;
const LOGO_SCALE = 3;

const svg = readFileSync(new URL('../ios/icon.svg', import.meta.url), 'utf8');
const logoViewBox = /data-logo-viewbox="([^"]+)"/.exec(svg)?.[1];
if (!logoViewBox || !svg.includes('id="background"')) {
  throw new Error('ios/icon.svg needs a data-logo-viewbox attribute and a #background group');
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Encodes RGBA pixels as an 8-bit RGB PNG (colour type 2), dropping alpha. */
function encodeRgbPng(rgba, width, height) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  let prev = Buffer.alloc(stride);
  let row = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (rgba[i + 3] !== 255) throw new Error(`Icon pixel ${x},${y} is not opaque`);
      row[x * 3] = rgba[i];
      row[x * 3 + 1] = rgba[i + 1];
      row[x * 3 + 2] = rgba[i + 2];
    }
    const o = y * (stride + 1);
    raw[o] = 4; // Paeth filter, which suits gradients.
    for (let i = 0; i < stride; i++) {
      const left = i >= 3 ? row[i - 3] : 0;
      const upLeft = i >= 3 ? prev[i - 3] : 0;
      raw[o + 1 + i] = (row[i] - paeth(left, prev[i], upLeft)) & 0xff;
    }
    [prev, row] = [row, prev];
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('sRGB', Buffer.from([0])),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const html = (markup) =>
  `<style>html,body{margin:0;background:none}svg{display:block;width:100vw;height:100vh}</style>${markup}`;

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
try {
  const icon = await browser.newPage({ viewport: { width: ICON_SIZE, height: ICON_SIZE } });
  await icon.setContent(html(svg));
  const shot = await icon.screenshot();
  const pixels = await icon.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = new OffscreenCanvas(img.width, img.height);
    const ctx = canvas.getContext('2d', { colorSpace: 'srgb' });
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, img.width, img.height);
    let bin = '';
    for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
    return btoa(bin);
  }, shot.toString('base64'));
  writeFileSync(
    new URL('AppIcon.appiconset/icon-1024.png', ASSETS),
    encodeRgbPng(Buffer.from(pixels, 'base64'), ICON_SIZE, ICON_SIZE),
  );

  const [, , w, h] = logoViewBox.split(/[\s,]+/).map(Number);
  const fit = LOGO_POINTS / Math.max(w, h);
  const logo = await browser.newPage({
    viewport: { width: Math.round(w * fit), height: Math.round(h * fit) },
    deviceScaleFactor: LOGO_SCALE,
  });
  await logo.setContent(html(svg));
  await logo.evaluate((viewBox) => {
    document.querySelector('svg').setAttribute('viewBox', viewBox);
    document.getElementById('background').remove();
  }, logoViewBox);
  writeFileSync(new URL('LaunchLogo.imageset/logo.png', ASSETS), await logo.screenshot({ omitBackground: true }));
} finally {
  await browser.close();
}
