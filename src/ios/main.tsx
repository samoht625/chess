import './setup.ts';
import '@fontsource-variable/geist/wght.css';
import { createRoot } from 'react-dom/client';
import { App } from '../App.tsx';
import { audioReturned, setSuspended } from '../platform.ts';
import '../styles.css';
import { boot, send, type ShellInsets } from './bridge.ts';
import './ios.css';
import './ipad.css';
import { listenForKeys } from './keys.ts';
import { layoutFor } from './layout.ts';

const root = document.documentElement;
const host = document.getElementById('root')!;

let current = boot.insets;

function setVar(name: string, value: number | null) {
  if (value === null) root.style.removeProperty(name);
  else root.style.setProperty(name, `${value}px`);
}

function setFlag(name: string, value: string | null) {
  if (value === null) delete root.dataset[name];
  else root.dataset[name] = value;
}

function applyLayout() {
  const { top, right, bottom, left, corner, fold } = layoutFor(current, window.innerWidth, window.innerHeight);
  setVar('--safe-t', top);
  setVar('--safe-r', right);
  setVar('--safe-b', bottom);
  setVar('--safe-l', left);
  setFlag('corner', corner?.side ?? null);
  setVar('--corner-l', corner?.side === 'left' ? corner.width : null);
  setVar('--corner-r', corner?.side === 'right' ? corner.width : null);
  setVar('--corner-h', corner?.height ?? null);
  setFlag('fold', fold?.axis ?? null);
  setVar('--fold-x', fold?.axis === 'x' ? fold.at : null);
  setVar('--fold-y', fold?.axis === 'y' ? fold.at : null);
  setVar('--crease', fold?.gap ?? null);
}

function applyInsets(insets: ShellInsets) {
  current = insets;
  applyLayout();
}
window.addEventListener('resize', applyLayout);

const isField = (target: EventTarget | null): target is HTMLInputElement =>
  target instanceof HTMLInputElement && target.type !== 'range';

/** Raises the screen just enough to keep a focused field above the keyboard. */
function applyKeyboard(height: number) {
  host.style.transform = '';
  const field = document.activeElement;
  if (height <= 0 || !isField(field)) return;
  const overlap = field.getBoundingClientRect().bottom + 16 - (window.innerHeight - height);
  if (overlap > 0) host.style.transform = `translateY(${-Math.ceil(overlap)}px)`;
}
document.addEventListener('focusout', () => {
  setTimeout(() => {
    if (!isField(document.activeElement)) applyKeyboard(0);
  });
});

const key = listenForKeys((on) => send({ t: 'typing', on }));
window.__tinychessShell = { pause: setSuspended, insets: applyInsets, keyboard: applyKeyboard, audio: audioReturned, key };

// Hover styles follow a trackpad or mouse, which an iPad may not report as its main pointer.
window.addEventListener('pointermove', (event) => {
  if (event.isTrusted) setFlag('pointer', event.pointerType === 'mouse' ? '' : null);
});
window.addEventListener('pointerdown', (event) => {
  if (event.isTrusted) setFlag('pointer', event.pointerType === 'mouse' ? '' : null);
});

const prevent = (event: Event) => event.preventDefault();
const outsideField = (event: Event) => {
  if (!isField(event.target)) event.preventDefault();
};
document.addEventListener('dragstart', prevent);
document.addEventListener('contextmenu', outsideField);
document.addEventListener('selectstart', outsideField);
document.addEventListener('gesturestart', prevent);
// Keep the page itself from scrolling when the keyboard opens.
window.addEventListener('scroll', () => {
  if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
});

const log = (text: unknown) => send({ t: 'log', text: String(text).slice(0, 500) });
window.addEventListener('error', (event) => log(event.message));
window.addEventListener('unhandledrejection', (event) => log(event.reason));
const report = console.error.bind(console);
console.error = (...args: unknown[]) => {
  report(...args);
  log(args.map(String).join(' '));
};

applyLayout();
createRoot(host).render(<App />);
// Reveal once the first screen has painted.
requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => send({ t: 'ready' }))));
