import assert from 'node:assert/strict';
import { test } from 'node:test';
import { START_FEN } from '../src/lib/chess.ts';
import type { GameRecord, Moment, Score } from '../src/lib/types.ts';
import { CAPTION_MAX } from '../src/review/config.ts';
import { explain } from '../src/review/explain.ts';
import * as L from '../src/review/lesson.ts';
import * as N from '../src/review/lines.ts';
import { allFinished, factsFor, pickFocus, recapSummary, timesSeen, withResult, withReviewed } from '../src/review/recap.ts';
import { betterCaption, captionText, gameCaption, playedCaption, questionCaption } from '../src/review/walkthrough.ts';
import { cp, gameFrom, mate, sampleRecord, ucis } from './sample.ts';

const game = sampleRecord();
const lessons = game.review!.moments.map((m, i) => L.buildLesson(game.moves, m, i, 'w', 'Bruno'));
const [one, two, three] = lessons;

function custom(sans: string, ply: number, best: string, reply: string, before: Score = cp(20), after: Score = cp(-300)) {
  const moves = gameFrom(sans.split(' '));
  const fen = moves[ply - 1]?.fen ?? START_FEN;
  const moment = explain({
    color: ply % 2 ? 'b' : 'w',
    moves,
    ply,
    fen,
    before,
    after,
    drop: 25,
    bestLine: ucis(fen, best),
    replyLine: ucis(moves[ply].fen, reply),
    opponent: 'Bruno',
  });
  return L.buildLesson(moves, moment, 0, ply % 2 ? 'b' : 'w', 'Bruno');
}

/** Plays a try in SAN and settles it with the given score and reply. */
function attempt(lesson: L.Lesson, state: L.LessonState, san: string, after = cp(0), reply = '') {
  const from = state.phase === 'reply' ? lesson.record.fen : lesson.fen;
  const [uci, ...rest] = ucis(from, `${san} ${reply}`);
  const next = L.answer(lesson, state, uci);
  return L.isChecking(next) ? L.settle(lesson, next, after, rest, L.lessonBaseline(lesson, null)) : next;
}

const atBetter = (lesson = one) => L.toBetter(L.showMe(L.startLesson(lesson)));

test('a punished lesson opens on question 1, the others on question 2', () => {
  const state = L.startLesson(one);
  assert.equal(state.phase, 'reply');
  assert.equal(N.fenOf(state.nav), game.moves[12].fen);
  assert.deepEqual(L.replyQuestion(one), {
    above: 'You played **7. Nxe5** and won a pawn.',
    ask: 'How did Bruno punish it?',
    below: 'Move a black piece on the board.',
  });
  assert.equal(L.replyQuestion(two).ask, 'Bruno missed the best reply. Can you find it?');
  assert.match(L.replyQuestion(two).above, /Bruno answered Qxb2\. You were already behind here\.$/);

  const quiet = custom('e4 e5 a3', 2, 'Nf3 Nc6', 'Nf6 Nc3', cp(20), cp(-100));
  assert.equal(L.startLesson(quiet).phase, 'better');
  assert.equal(L.betterQuestion(quiet, false).above, 'You played **2. a3**.');
  assert.equal(L.betterQuestion(one, true).below, 'Play it on the board. More than one move works here.');

  const missed = custom('e4 d5 a3', 2, 'exd5 Nf6', 'e6 Nc3');
  assert.equal(L.betterQuestion(missed, false).ask, 'There was something much stronger. Find it.');
  const mated = custom('e4 e5 Qh5 Nc6 Bc4 Nf6 d3', 6, 'Qxf7#', 'd6', mate(1), cp(0));
  assert.equal(L.betterQuestion(mated, false).ask, 'There was a checkmate here. Find it.');
});

test('the last move of a game has no reply to speak of', () => {
  const last = custom('e4 e5 Nf3 Nc6 Nxe5', 4, 'Bb5 a6', 'Nxe5');
  assert.equal(L.replyQuestion(last).above, 'You played **3. Nxe5**.');
  const state = L.showMe(L.startLesson(last));
  assert.doesNotMatch(L.replyBody(last, state.played), /Bruno (found|missed)/);
});

test('question 1 takes the stored reply at once and checks the others', () => {
  const start = L.startLesson(one);
  const found = L.answer(one, start, 'd8d4');
  assert.equal(found.phase, 'punish');
  assert.equal(found.reply.answer, 'clean');
  assert.equal(found.nav.at, 2);
  assert.equal(L.replyHeadline(one.diagnosis), 'That’s the fork.');
  assert.match(L.replyBody(one, found.played), /Bruno found it in the game too\.$/);

  assert.equal(L.isChecking(L.answer(one, start, 'd8e7')), true);
  const weak = attempt(one, start, 'Qe7', cp(100), 'Nf3');
  assert.equal(weak.phase, 'reply');
  assert.equal(L.tryWords(one, weak)!.body, 'After Qe7 you would be better.');
  const again = L.retry(weak);
  assert.equal(L.isOpen(again), true);
  assert.equal(L.answer(one, again, 'd8d4').reply.answer, 'helped');

  const actual = attempt(two, L.startLesson(two), 'Qxb2', cp(-300), 'O-O');
  assert.equal(actual.attempt!.outcome, 'actual');
  const other = attempt(two, L.startLesson(two), 'Qxb2', cp(-620), 'Bxc5 Qxa1+');
  assert.equal(other.phase, 'punish');
  assert.equal(other.played.own, true);
  assert.equal(N.moveOf(other.nav)!.san, 'Qxb2');
});

test('question 2 judges every try', () => {
  const start = atBetter();
  assert.equal(start.phase, 'better');
  assert.equal(start.nav.at, 0);

  const repeat = attempt(one, start, 'Nxe5');
  assert.equal(repeat.repeated, true);
  assert.equal(repeat.better.tries, 0);
  assert.equal(attempt(one, repeat, 'O-O').better.answer, 'clean');

  const good = attempt(one, start, 'Be3', cp(-5), 'Bxe3 fxe3');
  assert.equal(good.phase, 'result');
  assert.equal(good.found, 'good');
  assert.equal(captionText(L.ownCaption(one, good)), '7. Be3 works too. The engine’s first choice was O-O.');

  const close = attempt(one, start, 'h3', cp(-65), 'Be6');
  assert.equal(L.tryWords(one, close)!.label, 'Close');

  const fail = attempt(one, start, 'd4', cp(-150), 'exd4 O-O Bg4');
  const words = L.tryWords(one, fail)!;
  assert.equal(words.label, 'Not this one');
  assert.equal(words.headline, 'd4 loses a pawn.');
  assert.equal(fail.better.misses, 1);

  const seen = L.seeLine(fail);
  assert.deepEqual(seen.nav.line.moves.map((m) => m.san), ['d4', 'exd4']);
  const back = L.comeBack(seen);
  assert.equal(back.phase, 'better');
  assert.equal(L.isOpen(back), true);
});

test('hints come in two steps and stop', () => {
  let state = L.addHint(L.startLesson(one));
  assert.deepEqual(L.hintFor(one, 'reply', 1), { text: 'Look for one move that attacks two things.', square: null });
  state = L.addHint(L.addHint(state));
  assert.equal(state.reply.hints, 2);
  assert.deepEqual(L.hintFor(one, 'reply', 2), { text: 'It is a move with this queen.', square: 'd8' });
  assert.equal(L.betterHint(one), 'The pawn on e5 is not going anywhere. What has your king not done yet?');
  assert.equal(L.answer(one, state, 'd8d4').reply.answer, 'helped');
});

test('results are scored and saved once', () => {
  let state = L.answer(one, L.startLesson(one), 'd8d4');
  assert.equal(L.resultOf(one, state, 5), null);
  state = L.addHint(L.toBetter(state));
  state = L.retry(attempt(one, state, 'd4', cp(-150), 'exd4'));
  state = attempt(one, state, 'O-O');
  const result = L.resultOf(one, state, 5)!;
  assert.deepEqual(result, { reply: 'clean', better: 'helped', tries: 3, hints: 1, at: 5 });

  const saved = withResult(game, 0, result);
  assert.equal(withResult(saved, 0, { ...result, better: 'shown' }), saved);
  assert.equal(allFinished(game.review!, saved.lessons), false);
  assert.equal(withReviewed(withReviewed(saved, 9), 10).reviewed, 9);

  const reopened = L.startLesson(one, result);
  assert.equal(reopened.phase, 'result');
  assert.equal(reopened.revisited, true);
  assert.equal(L.restart(one, reopened).phase, 'reply');
  assert.equal(L.showMe(atBetter()).better.answer, 'shown');
});

test('the two moves at the foot switch lines', () => {
  const punish = L.showMe(L.startLesson(one));
  assert.equal(L.choose(punish, 'played').nav.at, 1);
  assert.equal(L.choose(punish, 'better').phase, 'better');
  const result = L.showMe(atBetter());
  assert.equal(L.choose(result, 'played').nav.line.kind, 'played');
  const away = { ...result, nav: N.play(result.nav, 'a6a5') };
  assert.equal(L.choose(away, 'better').nav.line, one.better);
});

test('captions along the lesson lines', () => {
  const along = (l: L.Lesson) =>
    l.played.moves.map((_, i) =>
      captionText(playedCaption(l.diagnosis, l.played.moves, i, l.moment.ply, l.moment.tag, l.moment.playedOutcome, 'Bruno')),
    );
  assert.deepEqual(along(one).slice(1), [
    '7… Qd4! One move, two threats: the knight on e5 and mate on f2. You can only stop one.',
    '8. Qe2 You stop the mate, but the knight still falls.',
    '8… Qxe5 Bruno takes the knight. You are down a knight for a pawn.',
  ]);
  assert.equal(along(three)[1], '23… Qxc3! Bruno takes the knight, and nothing takes back. You are down a knight.');
  assert.equal(
    captionText(questionCaption('7. Nxe5', one.played.moves[0], 'Blunder', 'Bruno')),
    '7. Nxe5?? You took the pawn on e5. Bruno has one reply that punishes it.',
  );
  for (const l of lessons) {
    for (const text of along(l)) assert.ok(text.length <= CAPTION_MAX, text);
    l.better.moves.forEach((_, i) => {
      const text = captionText(betterCaption(l.better.moves, i, l.moment.ply, 'w', 'Bruno', l.diagnosis.strength!.caption, L.betterExtra(l)));
      assert.ok(text.length <= CAPTION_MAX, text);
    });
    assert.ok(L.costSentence(l, L.storedPlayed(l)).length <= 100);
  }
  assert.equal(L.costHeadline('Down a knight for a pawn'), 'A knight for a pawn.');
  assert.equal(L.invite(L.storedPlayed(three)), 'You can try any defence on the board.');
});

test('captions in the full game', () => {
  const line = N.gameLine(game.moves.slice(0, 18).map((m) => m.uci));
  const say = (ply: number, extra = {}) => captionText(gameCaption({ step: line.moves[ply], ply, user: 'w', opponent: 'Bruno', ...extra }));
  assert.equal(say(12, { tag: 'Blunder', lesson: 0 }), '7. Nxe5?? Mistake 1. Open the lesson to work through it.');
  assert.equal(say(8, { tag: 'Inaccuracy', preferred: 'O-O' }), '5. Bxc6?! gives up a little. The engine preferred O-O.');
  assert.equal(say(8), '5. Bxc6 You take the knight.');
  assert.equal(say(0), '1. e4');
  assert.equal(say(17, { threats: [{ from: 'b2', to: 'a1', type: 'r', by: 'b' }] }), '9… Qxb2 Bruno takes the pawn and attacks the rook on a1.');
});

test('facts under the habit', () => {
  const none = { count: 1, of: 5 };
  const texts = (spent: number, clock: number) => factsFor({ spent, clock }, 'fork', none, []).map((f) => f.text);
  assert.deepEqual(texts(4000, 300_000), ['Played in 4 seconds']);
  assert.deepEqual(texts(5000, 300_000), []);
  assert.deepEqual(texts(4000, 59_000), []);
  assert.deepEqual(texts(4000, 18_000), ['You had 18 seconds left']);
  assert.deepEqual(
    factsFor({ spent: 9000, clock: 300_000 }, 'fork', { count: 3, of: 10 }, ['Nbd2', 'Be3', 'c3']).map((f) => f.text),
    ['Forks: 3 of your last 10 games', 'Also good: Nbd2, Be3'],
  );
});

test('patterns are counted over the last ten reviewed games', () => {
  const at = (i: number, version = 3): GameRecord => ({ ...game, id: `g${i}`, date: 100 - i, review: { ...game.review!, version } });
  const games = Array.from({ length: 14 }, (_, i) => at(i, i === 3 ? 2 : 3));
  assert.deepEqual(timesSeen(games, games[0], 'fork'), { count: 10, of: 10 });
  assert.deepEqual(timesSeen(games.slice(0, 4), games[0], 'fork'), { count: 3, of: 3 });
  assert.deepEqual(timesSeen(games, games[0], 'drift'), { count: 0, of: 10 });
});

test('the recap counts what he found and picks one habit', () => {
  const r = (better: 'clean' | 'helped' | 'shown') => ({ better, tries: 1, hints: 0, at: 0 });
  assert.equal(recapSummary(3, [r('clean'), r('helped'), r('shown')]), 'You found 2 of the 3 better moves yourself.');
  assert.equal(recapSummary(3, [r('shown'), r('shown'), r('shown')]), 'Three to remember.');
  assert.equal(recapSummary(1, [r('shown')]), 'One to remember.');
  assert.match(recapSummary(0, []), /^Nothing to criticise\./);

  const moments = game.review!.moments;
  const focus = pickFocus(moments, () => ({ count: 4, of: 10 }))!;
  assert.equal(focus.habit, 'Before you move a piece, check what it protects.');
  assert.equal(focus.reason, 'Removed the guard came up twice today and in 4 of your last 10 games.');
  const tie: Moment[] = [moments[1], moments[0]];
  assert.equal(pickFocus(tie, () => ({ count: 1, of: 1 }))!.pattern, 'fork');
  assert.equal(pickFocus([], () => ({ count: 0, of: 0 })), null);
});
