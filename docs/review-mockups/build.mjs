/**
 * Writes the static mockup pages of the new review from the screen definitions in screens.mjs.
 *   node docs/review-mockups/build.mjs
 * The boards are drawn from FENs with the app's own piece shapes, and every line shown was checked with the
 * bundled Stockfish, so the pages stay honest chess. Run render.mjs afterwards for the PNGs.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { PIECE_PATHS } from '../../src/components/piecePaths.ts';
import { screens } from './screens.mjs';

const here = new URL('.', import.meta.url);
export const game = JSON.parse(readFileSync(new URL('sample-game.json', here), 'utf8'));

const FILES = 'abcdefgh';

/* ---------- Chess helpers ---------- */

/** The position after `count` moves of the sample game. */
export function gameFen(count) {
  const chess = new Chess();
  for (const san of game.moves.slice(0, count)) chess.move(san);
  return chess.fen();
}

/** Plays SAN moves from a position and returns the FEN and the squares of each move. */
export function play(fen, sans) {
  const chess = new Chess(fen);
  const steps = [];
  for (const san of sans) {
    const move = chess.move(san);
    steps.push({ san: move.san, from: move.from, to: move.to, fen: chess.fen() });
  }
  return { fen: chess.fen(), steps, last: steps.at(-1) };
}

/** Lichess's win-probability curve, as in src/review/analyze.ts. */
export function winPercent({ cp, mate }) {
  if (mate !== null && mate !== undefined) return mate > 0 ? 100 : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/* ---------- Icons ---------- */

const ICONS = {
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  list: 'M9 6.5h10.5M9 12h10.5M9 17.5h10.5M4.8 6.5h.4M4.8 12h.4M4.8 17.5h.4',
  star: 'M12 4.2l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.6l-4.8 2.5.9-5.4-3.9-3.8 5.4-.8z',
  bulb: 'M9.3 17.3h5.4M10.2 20.3h3.6M12 3.7a5.9 5.9 0 0 0-3.5 10.6c.6.5.8 1 .8 1.6h5.4c0-.6.2-1.1.8-1.6A5.9 5.9 0 0 0 12 3.7z',
  eye: 'M2.8 12S6.2 5.8 12 5.8 21.2 12 21.2 12 17.8 18.2 12 18.2 2.8 12 2.8 12zM12 9.3a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4z',
  reset: 'M6 12a6 6 0 1 0 1.9-4.4M5.5 4.5V8.3h3.8',
  prev: 'M14.5 5.5 8 12l6.5 6.5',
  next: 'M9.5 5.5 16 12l-6.5 6.5',
  arrow: 'M4.5 12h14.5M13 6l6 6-6 6',
  check: 'M5 12.6l4.4 4.4L19 7.4',
  back: 'M9.5 7.5 5 12l4.5 4.5M5.5 12H14a5 5 0 0 1 5 5v.5',
  fork: 'M12 20.5v-7.5M12 13 6.5 6M12 13l5.5-7M6.5 6v3.6M6.5 6H10M17.5 6v3.6M17.5 6H14',
  shield: 'M12 3.5l7 2.6v5.3c0 4.3-2.9 7.4-7 9.1-4.1-1.7-7-4.8-7-9.1V6.1zM8.7 8.8l6.6 6.6',
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 7.8V12l2.8 2',
  flame: 'M12.6 3c.4 3.4 5.1 5.3 5.1 10.4a5.7 5.7 0 0 1-11.4 0c0-2.3 1.1-4 2.4-5.2.1 1.5.7 2.5 1.6 3C10.1 8.3 10.7 5 12.6 3z',
  play: 'M8 5.5v13l10.5-6.5z',
  repeat: 'M5 10a7 7 0 0 1 12.3-3.3M19 14a7 7 0 0 1-12.3 3.3M17.5 3.5v3.4h-3.4M6.5 20.5v-3.4h3.4',
  up: 'M6.5 14.5 12 9l5.5 5.5',
  down: 'M6.5 9.5 12 15l5.5-5.5',
  flat: 'M6 12h12',
  target: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  bolt: 'M13 3.5 5.5 13.5H11l-1 7 7.5-10H12z',
  compass: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM15.6 8.4l-2.1 5.1-5.1 2.1 2.1-5.1z',
};

export const icon = (name) =>
  `<svg class="icon icon-${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

/* ---------- Board ---------- */

function sprite() {
  const symbols = [];
  for (const color of ['w', 'b']) {
    for (const [type, shape] of Object.entries(PIECE_PATHS[color])) {
      symbols.push(
        `<symbol id="${color}${type}" viewBox="-3 -4 70 70">` +
          (shape.cross ? `<path class="glyph-cross" d="${shape.cross}"/>` : '') +
          `<path class="glyph-body" d="${shape.body}"/>` +
          (shape.lines ? `<path class="glyph-lines" d="${shape.lines}"/>` : '') +
          (shape.solids ? `<path class="glyph-solids" d="${shape.solids}"/>` : '') +
          '</symbol>',
      );
    }
  }
  return `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${symbols.join('')}</svg>`;
}

function piecesOf(fen) {
  const pieces = [];
  let rank = 8;
  let file = 0;
  for (const char of fen.split(' ')[0]) {
    if (char === '/') {
      rank--;
      file = 0;
    } else if (char >= '1' && char <= '8') {
      file += Number(char);
    } else {
      const type = char.toLowerCase();
      pieces.push({ color: char === type ? 'b' : 'w', type, square: FILES[file++] + rank });
    }
  }
  return pieces;
}

function position(square, orientation) {
  const file = FILES.indexOf(square[0]);
  const rank = Number(square[1]) - 1;
  return orientation === 'w' ? { x: file, y: 7 - rank } : { x: 7 - file, y: rank };
}

const place = (square, orientation) => {
  const { x, y } = position(square, orientation);
  return `transform:translate(${x * 100}%,${y * 100}%)`;
};

/**
 * An arrow as in src/components/Board.tsx. `made` arrows lie under the piece that moved; `thin` ones show a
 * threat and stop short of the piece they point at.
 */
function arrowPath({ from, to, tone, made = false, thin = false }, orientation) {
  const a = position(from, orientation);
  const b = position(to, orientation);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  const tail = made ? 0 : 0.32;
  const tip = length - (made ? 0.34 : thin ? 0.3 : 0.08);
  const head = thin ? 0.27 : 0.36;
  const wing = thin ? 0.18 : 0.25;
  const neck = tip - head;
  const half = thin ? 0.055 : 0.085;
  const d = `M${tail} ${-half}H${neck.toFixed(3)}V${-wing}L${tip.toFixed(3)} 0L${neck.toFixed(3)} ${wing}V${half}H${tail}A${half} ${half} 0 0 1 ${tail} ${-half}Z`;
  return `<path class="arrow ${tone}" transform="translate(${a.x + 0.5} ${a.y + 0.5}) rotate(${angle.toFixed(2)})" d="${d}"/>`;
}

/**
 * @param {object} o
 * @param {string} o.fen
 * @param {'w'|'b'} [o.orientation]
 * @param {string} [o.last] Squares of the last move, such as "f3e5".
 * @param {string} [o.check] Square of a king in check.
 * @param {string} [o.selected] A piece picked up, with `targets` as its legal squares.
 * @param {{square: string, capture?: boolean}[]} [o.targets]
 * @param {{from: string, to: string, tone: string, made?: boolean, thin?: boolean}[]} [o.arrows]
 * @param {{square: string, tone: 'danger'|'prize'|'nudge'}[]} [o.rings]
 * @param {{square: string, tone: string, text: string, left?: boolean}[]} [o.marks]
 * @param {{square: string, text: string, gain?: boolean}[]} [o.swings]
 * @param {boolean} [o.awaiting] The board waits for the player's answer.
 */
export function board({
  fen,
  orientation = 'w',
  last,
  check,
  selected,
  targets = [],
  arrows = [],
  rings = [],
  marks = [],
  swings = [],
  awaiting = false,
  coordinates = true,
}) {
  const out = [];
  const square = (name, cls, inner = '') => `<div class="square ${cls}" style="${place(name, orientation)}">${inner}</div>`;
  if (last) for (const name of [last.slice(0, 2), last.slice(2, 4)]) out.push(square(name, 'last'));
  if (selected) out.push(square(selected, 'selected'));
  if (check) out.push(square(check, 'check'));
  if (coordinates) {
    for (let i = 0; i < 8; i++) {
      out.push(
        `<div class="coordinates"><span class="rank ${i % 2 ? 'on-green' : 'on-cream'}" style="top:${i * 12.5}%">${orientation === 'w' ? 8 - i : i + 1}</span>` +
          `<span class="file ${i % 2 ? 'on-cream' : 'on-green'}" style="left:${i * 12.5}%">${FILES[orientation === 'w' ? i : 7 - i]}</span></div>`,
      );
    }
  }
  const svg = (list, made) =>
    list.length
      ? `<svg class="arrows${made ? ' made' : ''}" viewBox="0 0 8 8" aria-hidden="true">${list.map((arrow) => arrowPath(arrow, orientation)).join('')}</svg>`
      : '';
  out.push(svg(arrows.filter((arrow) => arrow.made), true));
  for (const piece of piecesOf(fen)) {
    out.push(
      `<div class="piece" style="${place(piece.square, orientation)}"><svg class="glyph glyph-${piece.color}" aria-hidden="true"><use href="#${piece.color}${piece.type}"/></svg></div>`,
    );
  }
  for (const target of targets) out.push(square(target.square, target.capture ? 'target-capture' : 'target'));
  for (const ring of rings) out.push(square(ring.square, `ring ${ring.tone}`));
  out.push(svg(arrows.filter((arrow) => !arrow.made), false));
  for (const mark of marks) {
    out.push(square(mark.square, 'mark-holder', `<span class="mark ${mark.tone}${mark.left ? ' left' : ''}">${mark.text}</span>`));
  }
  for (const swing of swings) {
    out.push(square(swing.square, 'mark-holder', `<span class="swing${swing.gain ? ' gain' : ''}">${swing.text}</span>`));
  }
  if (awaiting) out.push('<div class="awaiting"></div>');
  const side = orientation === 'w' ? 'White' : 'Black';
  return `<div class="board" role="img" aria-label="Chess board, ${side} at the bottom">${out.join('')}</div>`;
}

/* ---------- Dock: advantage bar, caption, trail ---------- */

/** Plain words for a score from the player's side. */
export function standing(score, opponent = game.opponent.name) {
  if (score.mate !== null && score.mate !== undefined) {
    return score.mate > 0 ? `You mate in ${score.mate}` : `${opponent} mates in ${-score.mate}`;
  }
  const size = Math.abs(score.cp);
  if (size < 30) return 'Even';
  const who = score.cp > 0 ? 'You’re' : `${opponent} is`;
  if (size < 100) return `${who} slightly better`;
  if (size < 300) return `${who} better`;
  return `${who} winning`;
}

export function formatScore({ cp, mate }) {
  if (mate !== null && mate !== undefined) return `${mate < 0 ? '−' : ''}M${Math.abs(mate)}`;
  const pawns = Math.abs(cp / 100).toFixed(1);
  return `${pawns === '0.0' ? '' : cp > 0 ? '+' : '−'}${pawns}`;
}

/**
 * @param {object} o
 * @param {{cp: number, mate?: number|null}} o.score From the player's side.
 * @param {boolean} [o.thinking] The engine has not settled yet.
 * @param {string} [o.standing] Words beside the bar, in place of the ones the score gives.
 * @param {boolean} [o.hidden] Keep the bar empty, where the score would give the answer away.
 * @param {string} o.caption HTML.
 * @param {{line: 'played'|'better'|'yours'|'game', label: string, anchor: string, at?: 'anchor', chips: {text: string, state?: 'done'|'now'|'ahead'}[]}} o.trail
 */
export function dock({ score, thinking = false, hidden = false, standing: words, caption, trail }) {
  const share = Math.round(winPercent({ mate: null, ...score }));
  const label = thinking
    ? 'Thinking…'
    : (words ?? `${standing({ mate: null, ...score })}<b>${formatScore({ mate: null, ...score })}</b>`);
  const chips = trail.chips
    .map(({ text, state = 'ahead' }) => {
      const cls = state === 'done' ? ' class="done"' : '';
      const current = state === 'now' ? ' aria-current="step"' : '';
      return `<li${cls}><button type="button"${current}>${text}</button></li>`;
    })
    .join('');
  const atAnchor = trail.at === 'anchor';
  return `<div class="dock">
        <div class="advantage" role="img" aria-label="Your winning chances: ${share} in 100">
          <div class="bar${game.color === 'b' ? ' black' : ''}${thinking ? ' thinking' : ''}${hidden ? ' hidden' : ''}"><span style="width:${share}%"></span></div>
          <span>${label}</span>
        </div>
        <p class="caption">${caption}</p>
        <div class="trail line-${trail.line}">
          <span class="label">${trail.label}</span>
          <button type="button" class="anchor${atAnchor ? '' : ' done'}"${atAnchor ? ' aria-current="step"' : ''}>${icon('reset')}${trail.anchor}</button>
          <ol class="chips${atAnchor ? '' : ' after-done'}" aria-label="The line on the board">${chips}</ol>
        </div>
      </div>`;
}

/* ---------- Top bar and graph ---------- */

const tagClass = (tag) => `tag-${tag.toLowerCase().replace(' ', '-')}`;
const moveNumber = (ply) => Math.floor(ply / 2) + 1;

/**
 * @param {object} o
 * @param {number|'recap'|'game'} o.current Index of the open lesson, or the recap or full game.
 * @param {number[]} [o.finished] Lessons already done.
 */
export function topbar({ current, finished = [] }) {
  const steps = game.review.moments
    .map((moment, index) => {
      const open = current === index;
      const done = finished.includes(index);
      const cls = [tagClass(moment.tag), done ? 'finished' : open ? '' : 'todo'].filter(Boolean).join(' ');
      return `<button type="button" class="${cls}"${open ? ' aria-current="step"' : ''} aria-label="Mistake ${index + 1}, move ${moveNumber(moment.ply)}${done ? ', done' : ''}"><b>${index + 1}</b>${open ? `<span>Move ${moveNumber(moment.ply)}</span>` : ''}${done && !open ? icon('check') : ''}</button>`;
    })
    .join('');
  return `<header class="topbar">
      <button type="button" class="close" aria-label="Close the review">${icon('close')}</button>
      <nav class="steps" aria-label="Your mistakes, in game order">
        ${steps}
        <button type="button" class="recap"${current === 'recap' ? ' aria-current="step"' : ''}>${icon('star')}<span>Recap</span></button>
      </nav>
      <button type="button" class="whole" aria-pressed="${current === 'game'}">${icon('list')}Game</button>
    </header>`;
}

/** The winning-chances graph of the real game, as src/components/EvalGraph.tsx draws it. */
export function graph({ cursor, selected = null }) {
  const scores = game.review.scores;
  const last = scores.length - 1;
  const points = scores.map((score, i) => [(i / last) * 100, 100 - winPercent(score)]);
  const path = points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(1)}`).join(' ');
  const dots = game.review.moments
    .map((moment, index) => {
      const [x, y] = points[moment.ply + 1];
      return `<button type="button" class="graph-dot ${tagClass(moment.tag)}" style="left:${x.toFixed(2)}%;top:clamp(10px, ${y.toFixed(1)}%, 100% - 10px)"${selected === index ? ' aria-current="true"' : ''}>${index + 1}</button>`;
    })
    .join('');
  const at = ((cursor / last) * 100).toFixed(2);
  return `<div class="graph">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Your winning chances over the game">
        <polygon points="0,100 ${path} 100,100"/><line class="middle" x1="0" x2="100" y1="50" y2="50"/><polyline points="${path}"/><line class="cursor" x1="${at}" x2="${at}" y1="0" y2="100"/>
      </svg>${dots}
    </div>`;
}

/* ---------- Page ---------- */

const STATUS_BAR = `<div class="device statusbar" aria-hidden="true"><span>9:41</span><svg viewBox="0 0 78 12"><path d="M0 8h3v4H0zM5 6h3v6H5zM10 3.5h3V12h-3zM15 1h3v11h-3z"/><path d="M34 2.2c-2.6 0-4.9 1-6.6 2.6l1.5 1.6A7.3 7.3 0 0 1 34 4.4c2 0 3.8.8 5.1 2l1.5-1.6A9.6 9.6 0 0 0 34 2.2zm0 4.2c-1.5 0-2.8.6-3.8 1.5l1.5 1.6a3.3 3.3 0 0 1 4.6 0l1.5-1.6a5.6 5.6 0 0 0-3.8-1.5zm0 3.6a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z"/><rect x="50" y=".5" width="23" height="11" rx="3" fill="none" stroke="#fffdf7" stroke-opacity=".45"/><rect x="51.8" y="2.3" width="19.4" height="7.4" rx="1.6"/><path d="M75 4v4c.8-.3 1.5-1.1 1.5-2S75.8 4.3 75 4z" fill-opacity=".45"/></svg></div>`;

function page({ id, title, phase, screenClass = '', stage, top, chart, coach, controls, raw }) {
  const main =
    raw ??
    `<section class="stage">
      ${stage}
    </section>
    ${top}
    ${chart ?? ''}
    ${coach}
    ${controls}`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${title} · review mockup</title>
    <meta name="mock-phase" content="${phase}" />
    <link rel="stylesheet" href="mock.css" />
  </head>
  <body>
    <!-- Generated by build.mjs from screens.mjs (${id}). Edit those and rebuild. -->
    ${sprite()}
    ${STATUS_BAR}
    <main class="screen review ${screenClass}${chart ? '' : ' no-graph'}">
    ${main}
    </main>
    <div class="device home" aria-hidden="true"></div>
    <div class="device fold" aria-hidden="true"></div>
    <script>
      // The one thing here that needs a script: a trail too long for its row scrolls to the move on the board,
      // and fades at whichever end has more moves beyond it.
      for (const chips of document.querySelectorAll('.chips')) {
        const now = chips.querySelector('[aria-current]');
        if (now) {
          const end = now.offsetLeft + now.offsetWidth;
          const ahead = now.parentElement.nextElementSibling ? 24 : 0;
          chips.scrollLeft = Math.max(0, end + ahead - chips.clientWidth);
        }
        chips.classList.toggle('more-before', chips.scrollLeft > 0);
        chips.classList.toggle('more-after', chips.scrollLeft + chips.clientWidth < chips.scrollWidth - 1);
      }
    </script>
  </body>
</html>
`;
}

const list = screens({ game, gameFen, play, board, dock, topbar, graph, icon, winPercent, standing, formatScore, tagClass });
for (const screen of list) {
  writeFileSync(new URL(`${screen.id}.html`, here), page(screen));
}

const gallery = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Review mockups</title>
    <style>
      body { margin: 0; padding: 32px; background: #18211b; color: #f3eedd; font: 15px/1.5 -apple-system, 'Inter', sans-serif; }
      h1 { font-size: 22px; } h2 { margin: 28px 0 8px; font-size: 14px; font-weight: 500; color: #b6bdae; }
      a { color: #a9cf93; } li { margin: 4px 0; } small { color: #8b9587; }
    </style>
  </head>
  <body>
    <h1>Review mockups</h1>
    <p>Open a page and resize the window: 951 × 669 is the Duo open, 390 × 844 a phone, 1440 × 900 a desktop.</p>
    ${[true, false]
      .map(
        (now) =>
          `<h2>${now ? 'Phase 1: the new review' : 'Later phases'}</h2><ul>${list
            .filter((screen) => (screen.phase === 'Phase 1') === now)
            .map((screen) => `<li><a href="${screen.id}.html">${screen.title}</a>${now ? '' : ` <small>${screen.phase}</small>`}</li>`)
            .join('')}</ul>`,
      )
      .join('')}
  </body>
</html>
`;
writeFileSync(new URL('index.html', here), gallery);
console.log(`Wrote ${list.length} pages and index.html`);
