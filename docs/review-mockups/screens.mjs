/**
 * The screens of the mockups. Each one is a state of the new review, shown with the sample game
 * (sample-game.json: Tido, White, loses to Bruno 1250 after 7. Nxe5?? Qd4).
 * Every score and line below was read off the bundled Stockfish at depth 18.
 */

/** Tido's win chance before and after each of his three mistakes, and how long he took. */
const LESSONS = [
  { number: 7, shift: ['50%', '17%'], spent: '4s', rushed: true },
  { number: 9, shift: ['16%', '9%'], spent: '11s', rushed: false },
  { number: 23, shift: ['11%', '4%'], spent: '6s', rushed: false },
];

export function screens({ game, gameFen, play, board, dock, topbar, graph, icon, winPercent, tagClass }) {
  const opponent = game.opponent.name;
  const before = gameFen(12);

  /* ---------- Pieces of the coach card ---------- */

  const beats = (count, now) =>
    `<div class="beats" role="img" aria-label="Step ${now + 1} of ${count}">${Array.from({ length: count }, (_, i) => `<i${i < now ? ' class="done"' : i === now ? ' class="now"' : ''}></i>`).join('')}</div>`;

  const meta = (index) => {
    const lesson = LESSONS[index];
    const { tag } = game.review.moments[index];
    return `<p class="meta">
        <span>Mistake ${index + 1} of 3 · Move ${lesson.number}</span>
        <span class="chip severity ${tagClass(tag)}">${tag}</span>
        <span class="chip" aria-label="Your winning chances went from ${lesson.shift[0]} to ${lesson.shift[1]}">${lesson.shift[0]} <span aria-hidden="true">→</span> <b>${lesson.shift[1]}</b></span>
        <span class="chip${lesson.rushed ? ' rushed' : ''}" aria-label="You spent ${lesson.spent} on this move">${icon('clock')}${lesson.spent}</span>
      </p>`;
  };

  const eyebrow = (state, text, { glyph, aside = '' } = {}) =>
    `<p class="eyebrow state-${state}">${glyph ? icon(glyph) : ''}${text}${aside}</p>`;

  /**
   * The two moves at the foot of the card. `played` and `better` are 'known', 'pressed', 'asking' or 'locked'.
   * While an answer is still missing the block is `filling`, which a phone has no room to show.
   */
  const compare = (played, better) => {
    const filling = [played, better].some((state) => state === 'asking' || state === 'locked');
    const row = (cls, state, mark, label, outcome, score) => {
      const open = state === 'known' || state === 'pressed';
      const attrs = open ? ` aria-pressed="${state === 'pressed'}"` : ' disabled';
      return `<button type="button" class="${cls}${open ? '' : ` ${state}`}"${attrs}>
          <span class="glyphmark">${mark}</span>
          <span class="what"><span>${label}</span><span class="outcome">${outcome}</span></span>
          ${score ? `<span class="score">${score}</span>` : ''}
        </button>`;
    };
    const playedRow =
      played === 'asking'
        ? row('played', 'asking', '??', 'You played <b>Nxe5</b>', 'What does it allow?', '−4.4')
        : row('played', played, '??', 'You played <b>Nxe5</b>', 'Down a knight for a pawn', '−4.4');
    const betterRow =
      better === 'locked'
        ? row('better', 'locked', '?', 'Better move', 'Comes next', '')
        : better === 'asking'
          ? row('better', 'asking', '?', 'Better move', 'Yours to find', '')
          : row('better', better, icon('check'), 'Better <b>O-O</b>', 'Even game', '0.0');
    return `<div class="compare${filling ? ' filling' : ''}" role="group" aria-label="The two moves">
        ${playedRow}
        ${betterRow}
      </div>`;
  };

  const controls = (...buttons) => `<div class="controls">
      ${buttons.join('\n      ')}
    </div>`;
  const step = (name, label, disabled = false) =>
    `<button type="button" class="square-btn" aria-label="${label}"${disabled ? ' disabled' : ''}>${icon(name)}</button>`;
  const wide = (html, cls = '', disabled = false) =>
    `<button type="button" class="wide${cls ? ` ${cls}` : ''}"${disabled ? ' disabled' : ''}>${html}</button>`;

  const lines = (title, depth, rows, { mine = false, thinking = false } = {}) => `<div class="lines${mine ? ' mine' : ''}">
        <p class="lines-head"><span>${title}</span><span class="depth${thinking ? ' thinking' : ''}"><i></i>depth ${depth}</span></p>
        ${rows
          .map((row, index) =>
            row
              ? `<button type="button"${index === 0 ? ' class="first"' : ''}><span class="move">${row[0]}</span><span class="score">${row[1]}</span><span class="rest">${row[2]}</span></button>`
              : '<button type="button" class="pending" disabled><span></span><span></span><span></span></button>',
          )
          .join('\n        ')}
      </div>`;

  const list = [];

  /* ---------- Phase 1: a lesson, from the first question to the takeaway ---------- */

  {
    const { fen } = play(before, ['Nxe5']);
    list.push({
      id: '01-lesson-what-it-allowed',
      title: 'Lesson, question 1: find the reply that punishes your move',
      phase: 'Phase 1',
      stage: `${board({
        fen,
        last: 'f3e5',
        arrows: [{ from: 'f3', to: 'e5', tone: 'played', made: true }],
        marks: [{ square: 'e5', tone: 'played', text: '??' }],
        awaiting: true,
      })}
      ${dock({
        score: { cp: -443 },
        caption: `<b>7. Nxe5<span class="bad">??</span></b> You took the pawn on e5. ${opponent} has one reply that punishes it.`,
        trail: {
          line: 'played',
          label: 'Your move',
          anchor: 'Move 7',
          chips: [
            { text: '7. Nxe5<sup>??</sup>', state: 'now' },
            { text: '7… ?' },
          ],
        },
      })}`,
      top: topbar({ current: 0 }),
      chart: graph({ cursor: 13, selected: 0 }),
      coach: `<article class="coach">
      ${beats(3, 0)}
      ${meta(0)}
      ${eyebrow('ask', `Your turn · play ${opponent}’s move`)}
      <div class="say">
        <p class="context">You played <b>7. Nxe5</b> and won a pawn.</p>
        <h2>How did ${opponent} punish it?</h2>
        <p class="ask">Move a black piece on the board.</p>
      </div>
      ${compare('asking', 'locked')}
    </article>`,
      controls: controls(wide(`${icon('bulb')}Hint`), wide(`${icon('eye')}Show me`)),
    });
  }

  {
    const { fen } = play(before, ['Nxe5', 'Qd4']);
    list.push({
      id: '02-lesson-reply-found',
      title: 'Lesson, question 1 answered: the threats drawn on the board',
      phase: 'Phase 1',
      stage: `${board({
        fen,
        last: 'd8d4',
        arrows: [
          { from: 'd8', to: 'd4', tone: 'played', made: true },
          { from: 'd4', to: 'e5', tone: 'threat', thin: true },
          { from: 'd4', to: 'f2', tone: 'threat', thin: true },
        ],
        rings: [
          { square: 'e5', tone: 'danger' },
          { square: 'f2', tone: 'danger' },
        ],
        marks: [
          { square: 'd4', tone: 'good', text: '✓' },
          { square: 'f2', tone: 'played', text: '#' },
        ],
      })}
      ${dock({
        score: { cp: -443 },
        caption: `<b>7… Qd4!</b> One move, two threats: the knight on e5 and mate on f2. You can only stop one.`,
        trail: {
          line: 'played',
          label: 'Your move',
          anchor: 'Move 7',
          chips: [
            { text: '7. Nxe5<sup>??</sup>', state: 'done' },
            { text: '7… Qd4', state: 'now' },
            { text: '8. Qe2' },
            { text: '8… Qxe5' },
          ],
        },
      })}`,
      top: topbar({ current: 0 }),
      chart: graph({ cursor: 14, selected: 0 }),
      coach: `<article class="coach">
      ${beats(3, 0)}
      ${meta(0)}
      ${eyebrow('found', 'Found it', { glyph: 'check' })}
      <div class="say">
        <h2>That’s the fork.</h2>
      </div>
      <p class="body">The queen attacks your knight and threatens <b>Qxf2#</b> with the same move. ${opponent} found it in the game too.</p>
      <p class="body">Step through to see what it cost.</p>
      ${compare('pressed', 'locked')}
    </article>`,
      controls: controls(step('reset', 'Back to move 7'), step('prev', 'Back one move'), wide(`Next<small>8. Qe2</small>${icon('next')}`, 'cream')),
    });
  }

  {
    const { fen } = play(before, ['Nxe5', 'Qd4', 'Qe2', 'Qxe5']);
    list.push({
      id: '03-lesson-what-it-cost',
      title: 'Lesson, end of the punishing line: what it cost',
      phase: 'Phase 1',
      stage: `${board({
        fen,
        last: 'd4e5',
        arrows: [{ from: 'd4', to: 'e5', tone: 'played', made: true }],
        swings: [{ square: 'e5', text: '−3' }],
      })}
      ${dock({
        score: { cp: -462 },
        caption: `<b>8… Qxe5</b> The knight is gone. You are down a knight for a pawn.`,
        trail: {
          line: 'played',
          label: 'Your move',
          anchor: 'Move 7',
          chips: [
            { text: '7. Nxe5<sup>??</sup>', state: 'done' },
            { text: '7… Qd4', state: 'done' },
            { text: '8. Qe2', state: 'done' },
            { text: '8… Qxe5', state: 'now' },
          ],
        },
      })}`,
      top: topbar({ current: 0 }),
      chart: graph({ cursor: 16, selected: 0 }),
      coach: `<article class="coach">
      ${beats(3, 0)}
      ${meta(0)}
      ${eyebrow('miss', 'What it cost')}
      <div class="say">
        <h2>A knight for a pawn.</h2>
      </div>
      <p class="body">Nxe5 won a pawn for one move. Qd4 won it back with a knight on top, and every defence loses the piece.</p>
      <p class="body">Try another eighth move on the board if you want to check.</p>
      ${compare('pressed', 'locked')}
    </article>`,
      controls: controls(step('reset', 'Back to move 7'), step('prev', 'Back one move'), wide(`Find a better move${icon('arrow')}`, 'primary')),
    });
  }

  list.push({
    id: '04-lesson-find-better',
    title: 'Lesson, question 2: find a better move, with a hint showing',
    phase: 'Phase 1',
    stage: `${board({
      fen: before,
      selected: 'e1',
      targets: [{ square: 'f1' }, { square: 'e2' }, { square: 'd2' }, { square: 'g1' }],
      arrows: [{ from: 'f3', to: 'e5', tone: 'ghost', made: true }],
      awaiting: true,
    })}
      ${dock({
        score: { cp: 2 },
        caption: `<b>Move 7</b> White to move. The faded arrow is the move you played.`,
        trail: {
          line: 'better',
          label: 'Better',
          anchor: 'Move 7',
          at: 'anchor',
          chips: [{ text: '7. ?' }],
        },
      })}`,
    top: topbar({ current: 0 }),
    chart: graph({ cursor: 12, selected: 0 }),
    coach: `<article class="coach">
      ${beats(3, 1)}
      ${meta(0)}
      ${eyebrow('ask', 'Your turn')}
      <div class="say">
        <p class="context">Take it back.</p>
        <h2>Find a better move than Nxe5.</h2>
        <p class="ask">Play it on the board. More than one move works here.</p>
      </div>
      <p class="hint">${icon('bulb')}<span>The e5 pawn is not going anywhere. What has your king not done yet?</span></p>
      ${compare('known', 'asking')}
    </article>`,
    controls: controls(wide(`${icon('bulb')}Another hint`), wide(`${icon('eye')}Show me`)),
  });

  {
    const { fen } = play(before, ['d4']);
    list.push({
      id: '05-lesson-wrong-try',
      title: 'Lesson, question 2: a try that fails, with the reply that punishes it',
      phase: 'Phase 1',
      stage: `${board({
        fen,
        last: 'd3d4',
        arrows: [{ from: 'e5', to: 'd4', tone: 'played' }],
        marks: [{ square: 'd4', tone: 'try', text: '?', left: true }],
      })}
      ${dock({
        score: { cp: -166 },
        caption: `<b>7. d4<span class="bad">?</span></b> gives up a pawn. After <b>exd4</b> you cannot take back: Nxd4 loses the knight to Qxd4.`,
        trail: {
          line: 'yours',
          label: 'Your try',
          anchor: 'Move 7',
          chips: [
            { text: '7. d4<sup>?</sup>', state: 'now' },
            { text: '7… exd4' },
          ],
        },
      })}`,
      top: topbar({ current: 0 }),
      chart: graph({ cursor: 12, selected: 0 }),
      coach: `<article class="coach">
      ${beats(3, 1)}
      ${meta(0)}
      ${eyebrow('miss', 'Not this one')}
      <div class="say">
        <h2>d4 loses a pawn.</h2>
      </div>
      <p class="body">${opponent} takes it, and his bishop and queen both guard d4, so you never win it back.</p>
      <p class="body">Look for a move that leaves nothing to take.</p>
      ${compare('known', 'asking')}
    </article>`,
      controls: controls(wide(`${icon('eye')}Show me`, 'quiet'), wide(`See the line${icon('next')}`, 'quiet'), wide('Try again', 'primary')),
    });
  }

  {
    const { fen } = play(before, ['O-O']);
    list.push({
      id: '06-lesson-result',
      title: 'Lesson, result: the pattern, the habit and both moves side by side',
      phase: 'Phase 1',
      stage: `${board({
        fen,
        last: 'e1g1',
        arrows: [{ from: 'e1', to: 'g1', tone: 'best', made: true }],
        marks: [{ square: 'g1', tone: 'best', text: '✓' }],
      })}
      ${dock({
        score: { cp: 0 },
        caption: `<b>7. O-O</b> King safe, rook in play. The e5 pawn was never free, so there was no hurry.`,
        trail: {
          line: 'better',
          label: 'Better',
          anchor: 'Move 7',
          chips: [
            { text: '7. O-O', state: 'now' },
            { text: '7… Bd6' },
            { text: '8. Nbd2' },
          ],
        },
      })}`,
      top: topbar({ current: 0 }),
      chart: graph({ cursor: 12, selected: 0 }),
      coach: `<article class="coach">
      ${beats(3, 2)}
      ${meta(0)}
      ${eyebrow('found', 'You found it', { glyph: 'check', aside: '<span class="aside pattern-name"><b>Fork</b></span>' })}
      <div class="takeaway">
        <span class="pattern-icon">${icon('fork')}</span>
        <p class="name"><b>Fork</b>Seeing their threats</p>
        <p class="what">One move attacked two things: your knight and f2.</p>
      </div>
      <div class="habit">
        ${eyebrow('found', 'Next time')}
        <q>Before you take something, ask what their queen can do next.</q>
      </div>
      <p class="facts">
        <span class="chip rushed">${icon('clock')}Played in 4 seconds</span>
        <span class="chip">${icon('repeat')}Forks: 3 of your last 10 games</span>
      </p>
      ${compare('known', 'pressed')}
    </article>`,
      controls: controls(
        step('reset', 'Back to move 7'),
        step('prev', 'Back one move'),
        step('next', 'Forward one move'),
        wide(`Next mistake${icon('arrow')}`, 'primary'),
      ),
    });
  }

  /* ---------- Phase 1: exploring ---------- */

  {
    const { fen } = play(before, ['Nxe5', 'Qd4', 'Ng4']);
    const trail = {
      line: 'yours',
      label: 'Your try',
      anchor: 'Move 7',
      atEnd: true,
      chips: [
        { text: '7. Nxe5<sup>??</sup>', state: 'done' },
        { text: '7… Qd4', state: 'done' },
        { text: '8. Ng4<sup>?</sup>', state: 'now' },
      ],
    };
    const back = `<button type="button" class="aside text-button">${icon('back')}Back to the lesson</button>`;
    list.push({
      id: '07-explore',
      title: 'Exploring: your own move, the reply that punishes it and the engine’s lines',
      phase: 'Phase 1',
      stage: `${board({
        fen,
        last: 'e5g4',
        arrows: [{ from: 'f6', to: 'g4', tone: 'played' }],
        marks: [{ square: 'g4', tone: 'try', text: '?' }],
      })}
      ${dock({
        score: { cp: -587 },
        caption: `<b>8. Ng4<span class="bad">?</span></b> The knight runs, but <b>Nxg4</b> takes it. Take back, and Qxf2+ then Bxg4 is mate.`,
        trail,
      })}`,
      top: topbar({ current: 0 }),
      chart: graph({ cursor: 14, selected: 0 }),
      coach: `<article class="coach">
      ${beats(3, 0)}
      ${meta(0)}
      ${eyebrow('explore', 'Exploring', { glyph: 'compass', aside: back })}
      <div class="verdict bad">
        <h2>8. Ng4 <em>still loses the knight</em></h2>
        <p class="body">Every eighth move loses a piece. The fork had already decided it.</p>
      </div>
      ${lines(`${opponent}’s best replies`, 18, [
        ['Nxg4', '−5.9', '9. O-O Qd6 10. g3 Ba7'],
        ['Bxg4', '−5.4', '9. Qd2 Be6 10. O-O O-O-O'],
        ['Bb4+', '−0.5', '9. c3 Nxg4 10. Qd2 Nxf2'],
      ])}
      ${compare('known', 'locked')}
    </article>`,
      controls: controls(step('reset', 'Back to move 7'), step('prev', 'Back one move'), wide(`Play<small>8… Nxg4</small>${icon('next')}`, 'cream')),
    });

    list.push({
      id: '08-explore-thinking',
      title: 'Exploring: the half second while the engine checks a move',
      phase: 'Phase 1',
      stage: `${board({ fen, last: 'e5g4' })}
      ${dock({
        score: { cp: -443 },
        thinking: true,
        caption: `<b>8. Ng4</b> Checking your move…`,
        trail: { ...trail, chips: [...trail.chips.slice(0, 2), { text: '8. Ng4', state: 'now' }] },
      })}`,
      top: topbar({ current: 0 }),
      chart: graph({ cursor: 14, selected: 0 }),
      coach: `<article class="coach">
      ${beats(3, 0)}
      ${meta(0)}
      ${eyebrow('explore', 'Exploring', { glyph: 'compass', aside: back })}
      <div class="verdict">
        <h2>8. Ng4 <em style="color:var(--ink-3)">checking…</em></h2>
        <p class="body">The verdict appears once the engine has looked ten moves deep.</p>
      </div>
      ${lines(
        `${opponent}’s best replies`,
        7,
        [['Nxg4', '−4.9', '9. Qe2 Qxf2+ 10. Qxf2'], null, null],
        { thinking: true },
      )}
      ${compare('known', 'locked')}
    </article>`,
      controls: controls(step('reset', 'Back to move 7'), step('prev', 'Back one move'), wide('Thinking…', '', true)),
    });
  }

  /* ---------- Phase 1: the full game ---------- */

  {
    const count = 18;
    const fen = gameFen(count);
    const scores = game.review.scores;
    const lessonAt = new Map(game.review.moments.map((moment, index) => [moment.ply, index]));
    const tagOf = (ply) => {
      if (lessonAt.has(ply)) return game.review.moments[lessonAt.get(ply)].tag;
      const drop = winPercent(scores[ply]) - winPercent(scores[ply + 1]);
      return drop >= 15 ? 'Blunder' : drop >= 8 ? 'Mistake' : drop >= 3 ? 'Inaccuracy' : null;
    };
    const rows = [];
    for (let ply = 6; ply < 26; ply += 2) {
      const cell = (at) => {
        const san = game.moves[at];
        const tag = at % 2 === 0 ? tagOf(at) : null;
        const lesson = lessonAt.has(at) ? `<span class="lesson-link ${tagClass(tag)}">${lessonAt.get(at) + 1}</span>` : '';
        return `<button type="button"${tag && !lesson ? ` class="${tagClass(tag)}"` : ''}${at + 1 === count ? ' aria-current="step"' : ''}>${san}${lesson}</button>`;
      };
      rows.push(`<li><span class="number">${ply / 2 + 1}.</span>${cell(ply)}${cell(ply + 1)}</li>`);
    }
    list.push({
      id: '09-full-game',
      title: 'Full game: every move, the graph and live lines from any position',
      phase: 'Phase 1',
      stage: `${board({
        fen,
        last: 'e5b2',
        arrows: [
          { from: 'b2', to: 'a1', tone: 'threat', thin: true },
          { from: 'e3', to: 'c5', tone: 'best' },
        ],
        rings: [{ square: 'a1', tone: 'danger' }],
      })}
      ${dock({
        score: { cp: -590 },
        caption: `<b>9… Qxb2</b> ${opponent} takes the b2 pawn and attacks the rook on a1, which cannot move.`,
        trail: {
          line: 'game',
          label: 'Game',
          anchor: 'Start',
          atEnd: true,
          chips: [
            { text: '8. Qe2', state: 'done' },
            { text: '8… Qxe5', state: 'done' },
            { text: '9. Be3<sup>?!</sup>', state: 'done' },
            { text: '9… Qxb2', state: 'now' },
          ],
        },
      })}`,
      top: topbar({ current: 'game', finished: [0] }),
      chart: graph({ cursor: count }),
      coach: `<article class="coach">
      <p class="meta keep"><span>Move 9 of 43 · you were White</span><span class="chip">Accuracy <b>${game.review.accuracy}%</b></span></p>
      <ol class="moves" aria-label="Moves">
        ${rows.join('\n        ')}
      </ol>
      <div class="divider"></div>
      ${lines(
        'Your best moves here',
        18,
        [
          ['Bxc5', '−5.9', '10… Qxa1 11. O-O Qe5'],
          ['O-O', '−7.0', '10… Bxe3 11. Qxe3 Qxa1'],
          ['h3', '−7.2', '10… Bb4+ 11. Bd2 Bxd2+'],
        ],
        { mine: true },
      )}
    </article>`,
      controls: controls(
        wide(`${icon('prev')}Prev`),
        wide(`${icon('play')}Play`, 'cream'),
        wide(`Next${icon('next')}`),
      ),
    });
  }

  /* ---------- Phase 1: the recap and the wait before the review ---------- */

  {
    const fen = gameFen(game.moves.length);
    const lessons = [
      ['Fork', 'Move 7 · Nxe5 let the queen into d4', 'found', 'Found it'],
      ['Removed the guard', 'Move 9 · Be3 left b2 to the queen', 'helped', 'With a hint'],
      ['Removed the guard', 'Move 23 · Bb6 left the knight on c3', 'shown', 'Shown'],
    ];
    list.push({
      id: '10-recap',
      title: 'Recap: what the three lessons were and what to take into the next game',
      phase: 'Phase 1',
      screenClass: 'summary',
      stage: `${board({ fen, last: 'd7d3', check: 'h3' })}
      ${dock({
        score: { cp: 0, mate: -1 },
        standing: 'Checkmate',
        caption: `<b>43… Rd3#</b> The final position. The game was decided on move 7.`,
        trail: {
          line: 'game',
          label: 'Game',
          anchor: 'Start',
          chips: [
            { text: '42… Qg1+', state: 'done' },
            { text: '43. Kh3', state: 'done' },
            { text: '43… Rd3#', state: 'now' },
          ],
        },
      })}`,
      top: topbar({ current: 'recap', finished: [0, 1, 2] }),
      chart: graph({ cursor: game.moves.length }),
      coach: `<article class="coach">
      <div class="recap-head">
        <h2>Review done</h2>
        <p>You found 2 of the 3 better moves yourself.</p>
      </div>
      <div class="lessons">
        ${lessons
          .map(
            ([title, sub, state, label], index) => `<button type="button">
          <b class="num ${tagClass(game.review.moments[index].tag)}">${index + 1}</b>
          <span><span class="title">${title}</span><span class="sub">${sub}</span></span>
          <span class="outcome-pill ${state}">${state === 'shown' ? icon('eye') : icon('check')}${label}</span>
        </button>`,
          )
          .join('\n        ')}
      </div>
      <div class="focus">
        ${eyebrow('found', 'Take this into your next game')}
        <q>Before you move a piece, check what it protects.</q>
        <p>Removed the guard came up twice today and in 4 of your last 10 games.</p>
      </div>
      <p class="stats"><span>Rating 1174 → <b>1158</b><em>−16</em></span><span>${icon('flame')}<b>4-day streak</b></span></p>
    </article>`,
      controls: controls(wide('New game'), wide('Rematch', 'primary')),
    });

    list.push({
      id: '11-review-being-prepared',
      title: 'Waiting: the review is still being prepared',
      phase: 'Phase 1',
      screenClass: 'waiting',
      stage: `${board({ fen, last: 'd7d3', check: 'h3' })}
      ${dock({
        score: { cp: 0, mate: -1 },
        standing: 'Checkmate',
        caption: `<b>43… Rd3#</b> The final position. Step through the game while the review is prepared.`,
        trail: {
          line: 'game',
          label: 'Game',
          anchor: 'Start',
          chips: [
            { text: '42… Qg1+', state: 'done' },
            { text: '43. Kh3', state: 'done' },
            { text: '43… Rd3#', state: 'now' },
          ],
        },
      })}`,
      top: `<header class="topbar">
      <button type="button" class="close" aria-label="Close the review">${icon('close')}</button>
      <nav class="steps"><button type="button" class="recap" disabled>Review · 64%</button></nav>
      <button type="button" class="whole" aria-pressed="true">${icon('list')}Game</button>
    </header>`,
      coach: `<article class="coach">
      ${eyebrow('wait', 'Reviewing your game')}
      <div class="say">
        <h2>Finding the three moments that mattered</h2>
        <p class="ask">About five seconds. Your first question follows.</p>
      </div>
      <div class="progress" role="progressbar" aria-valuenow="64" aria-valuemin="0" aria-valuemax="100"><span style="width:64%"></span></div>
      <ul class="checklist">
        <li class="done">${icon('check')}Read all 86 positions</li>
        <li class="now"><i></i>Looking deeper at your 7 costliest moves</li>
        <li class="later"><i></i>Working out why each one failed</li>
      </ul>
    </article>`,
      controls: controls(
        wide(`${icon('prev')}Prev`),
        wide(`${icon('play')}Replay`, 'cream'),
        wide(`Next${icon('next')}`, '', true),
      ),
    });
  }

  /* ---------- Later phases ---------- */

  {
    const thumbs = [gameFen(12), gameFen(16), gameFen(44)]
      .map((fen) => board({ fen, coordinates: false }))
      .join('');
    list.push({
      id: '12-home-warm-up-and-focus',
      title: 'Home, later: a warm-up from your own games and one focus for the next game',
      phase: 'Phase 2 and 3',
      screenClass: 'setup',
      raw: `<section class="stage">
      ${board({ fen: gameFen(0) })}
    </section>
    <div class="panel">
      <header class="rating-header">
        <div>
          <h1>Your rating</h1>
          <div class="rating-value"><strong>1158</strong></div>
        </div>
        <div class="streak">${icon('flame')}<strong>4-day streak</strong><span>Play today to keep it</span></div>
      </header>
      <section class="tile warm">
        <div>
          ${eyebrow('found', 'Warm-up · about a minute')}
          <h2>3 positions from your own games</h2>
          <p>Two you missed this week, one from Dec 12 that is due again.</p>
        </div>
        <button type="button" class="secondary">Start</button>
        <div class="thumbs">${thumbs}</div>
      </section>
      <section class="tile">
        ${eyebrow('explore', 'Coach’s focus for this game')}
        <h2>Before you move a piece, check what it protects.</h2>
        <p>Removed the guard cost you material in 4 of your last 10 games.</p>
      </section>
      <section class="tile">
        <div class="opponent-row">
          <div><span>Opponent</span><br /><strong>1250</strong> <span>Bruno · goes after loose pieces</span></div>
          <span class="pick">${icon('target')}Coach’s pick</span>
        </div>
      </section>
      <button type="button" class="primary start">Play <span>10 min each</span></button>
    </div>`,
    });
  }

  list.push({
    id: '13-warm-up-position',
    title: 'Warm-up, later: one of your own positions comes back',
    phase: 'Phase 2',
    stage: `${board({ fen: before, awaiting: true })}
      ${dock({
        score: { cp: 2 },
        hidden: true,
        standing: 'Hidden until you answer',
        caption: `<b>Your game against ${opponent}, Dec 31</b> Move 7, White to move.`,
        trail: {
          line: 'better',
          label: 'Warm-up',
          anchor: 'Move 7',
          at: 'anchor',
          chips: [{ text: '7. ?' }],
        },
      })}`,
    top: `<header class="topbar">
      <button type="button" class="close" aria-label="Leave the warm-up">${icon('close')}</button>
      <nav class="steps" aria-label="Warm-up positions">
        <button type="button" class="tag-inaccuracy" aria-current="step"><b>1</b><span>of 3</span></button>
        <button type="button" class="tag-inaccuracy todo"><b>2</b></button>
        <button type="button" class="tag-inaccuracy todo"><b>3</b></button>
      </nav>
      <button type="button" class="whole">${icon('repeat')}Due today</button>
    </header>`,
    coach: `<article class="coach">
      ${eyebrow('ask', 'Your turn')}
      <div class="say">
        <p class="context">You have been here before.</p>
        <h2>Find a good move for White.</h2>
        <p class="ask">Any move that keeps the game level counts.</p>
      </div>
      <p class="body" style="margin-top:auto;color:var(--ink-3);font-size:13.5px">Find it without a hint and this position comes back in a week. Miss it and it returns tomorrow.</p>
    </article>`,
    controls: controls(wide(`${icon('bulb')}Hint`), wide(`${icon('eye')}Show me`)),
  });

  {
    const { fen } = play(gameFen(44), ['Bb6']);
    const meter = (pattern) =>
      `<span class="meter" role="img" aria-label="Last 10 games">${[...pattern].map((c) => `<i${c === 'x' ? ' class="hit"' : c === 'o' ? ' class="clean"' : ''}></i>`).join('')}</span>`;
    const skill = (name, group, pattern, trend, text) => `<div class="skill">
          <span class="label">${name}<small>${group}</small></span>
          <span class="trend ${trend}">${icon(trend === 'up' ? 'down' : trend === 'down' ? 'up' : 'flat')}${text}</span>
          ${meter(pattern)}
        </div>`;
    list.push({
      id: '14-your-patterns',
      title: 'Your patterns, later: what keeps costing you games and what is improving',
      phase: 'Phase 3',
      screenClass: 'setup profile',
      raw: `<section class="stage">
      ${board({
        fen,
        last: 'a5b6',
        arrows: [
          { from: 'a5', to: 'b6', tone: 'played', made: true },
          { from: 'd3', to: 'c3', tone: 'threat', thin: true },
        ],
        rings: [{ square: 'c3', tone: 'danger' }],
        marks: [{ square: 'b6', tone: 'played', text: '?' }],
      })}
      ${dock({
        score: { cp: -867 },
        caption: `<b>Latest: 23. Bb6</b> against ${opponent} today. The bishop was the knight’s only guard.`,
        trail: {
          line: 'played',
          label: 'Removed the guard',
          anchor: 'Move 23',
          chips: [
            { text: '23. Bb6<sup>?</sup>', state: 'now' },
            { text: '23… Qxc3' },
          ],
        },
      })}
    </section>
    <div class="panel">
      <header class="rating-header">
        <div>
          <h1>Your patterns · last 10 games</h1>
          <div class="rating-value"><strong style="font-size:26px;letter-spacing:-0.02em">What costs you games</strong></div>
        </div>
      </header>
      <section class="tile focus-tile">
        ${eyebrow('explore', 'Coach’s focus')}
        <h2>Removed the guard</h2>
        <p>You moved a piece that was protecting another. 4 of your last 10 games, down from 6.</p>
        ${meter('xoxxoooxoo')}
      </section>
      <section class="tile">
        <div class="skills">
          ${skill('Fork', 'Seeing their threats', 'oxooxoooxo', 'flat', '3 of 10')}
          ${skill('Missed a free piece', 'Taking your chances', 'xxooooooxo', 'up', '3 of 10, was 5')}
          ${skill('King left in the middle', 'King safety', 'ooooxooooo', 'up', '1 of 10, was 4')}
          ${skill('Moved in under 5 seconds', 'Time', 'xxoxxoxxox', 'down', '7 of 10')}
        </div>
        <p class="legend"><span><i style="background:var(--blunder)"></i>cost material</span><span><i style="background:var(--green)"></i>clean game</span><span>oldest to newest</span></p>
      </section>
      <button type="button" class="secondary start" style="height:46px;font-size:15px">Practise Removed the guard <span>5 positions</span></button>
    </div>`,
    });
  }

  return list;
}
