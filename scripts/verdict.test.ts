import assert from 'node:assert/strict';
import { test } from 'node:test';
import { START_FEN } from '../src/lib/chess.ts';
import type { Color, Score } from '../src/lib/types.ts';
import { ACCEPT_LOSS, CAPTION_MAX } from '../src/review/config.ts';
import { lossBetween } from '../src/review/score.ts';
import { acceptsReply, goodMoves, gradeFor, judge, judgeTry, verdictOn } from '../src/review/verdict.ts';
import { caption, captionText } from '../src/review/walkthrough.ts';
import { cp, mate, sampleRecord, ucis } from './sample.ts';

const game = sampleRecord();
const LESSON = game.moves[11].fen;

/** A score that loses about `loss` points from level. */
function losing(loss: number): Score {
  let value = 0;
  while (lossBetween(cp(0), cp(value)) < loss) value--;
  return cp(value);
}

test('grades follow the loss in winning chances', () => {
  assert.deepEqual([0, 0.9, 1, 4, 4.1, 8, 8.1, 15, 15.1].map(gradeFor), [
    'best', 'best', 'good', 'good', 'inaccuracy', 'inaccuracy', 'mistake', 'mistake', 'blunder',
  ]);
});

test('the first choice is best whatever the numbers say, and a new mate is a blunder', () => {
  const base = { score: cp(0), line: ['e2e4'] };
  assert.deepEqual(judge('e2e4', base, cp(-300)), { grade: 'best', loss: 0 });
  assert.equal(judge('d2d4', { ...base, also: ['d2d4'] }, cp(-300)).grade, 'best');
  assert.equal(judge('d2d4', base, cp(50)).loss, 0);
  assert.equal(judge('d2d4', { score: cp(-1500), line: ['e2e4'] }, mate(-5)).grade, 'blunder');
});

test('question 2 accepts exactly the moves within the accepted loss', () => {
  for (const stored of ['e2e4', 'g1f3']) {
    const base = { score: cp(0), line: [stored] };
    for (let value = 0; value > -200; value -= 3) {
      const result = judgeTry('d2d4', 'a2a3', base, cp(value));
      assert.equal(result === 'good', lossBetween(cp(0), cp(value)) <= ACCEPT_LOSS, `${value}`);
    }
  }
  const base = { score: cp(0), line: ['e2e4'] };
  assert.equal(judgeTry('e2e4', 'a2a3', base, cp(0)), 'best');
  assert.equal(judgeTry('a2a3', 'a2a3', base, cp(0)), 'repeat');
  assert.equal(judgeTry('d2d4', 'a2a3', base, losing(6)), 'close');
  assert.equal(judgeTry('d2d4', 'a2a3', base, losing(12)), 'fail');
  assert.equal(judgeTry('d2d4', 'a2a3', { score: mate(2), line: ['e2e4'] }, cp(600)), 'mate-missed');
  assert.equal(judgeTry('d2d4', 'a2a3', { score: mate(2), line: ['e2e4'] }, mate(3)), 'good');
});

test('question 1 accepts replies close to the engine’s', () => {
  assert.equal(acceptsReply(cp(-443), cp(-420)), true);
  assert.equal(acceptsReply(cp(-443), cp(-500)), true);
  assert.equal(acceptsReply(cp(-443), cp(0)), false);
  assert.equal(acceptsReply(cp(-443), cp(100)), false);
});

test('good moves are those near the best', () => {
  const lines = [cp(0), losing(3), losing(6)].map((score) => ({ score }));
  assert.equal(goodMoves(lines).length, 2);
});

function verdict(fen: string, line: string, after: Score, best = '', before = cp(0), user: Color = 'w') {
  const [move, ...replyLine] = ucis(fen, line);
  const v = verdictOn({ fen, move, base: { score: before, line: ucis(fen, best) }, after, replyLine, user, opponent: 'Bruno' });
  assert.ok(captionText(caption('12. Nxe5', v.caption, '??')).length <= CAPTION_MAX);
  assert.notEqual(v.caption, v.detail);
  return v;
}

test('captions for sound moves', () => {
  assert.equal(verdict(START_FEN, 'e4 e5', cp(0), 'e4').caption, 'is the engine’s first choice.');
  const good = verdict(START_FEN, 'd4 d5', losing(2), 'e4');
  assert.equal(good.words, 'good move');
  assert.equal(good.caption, 'works too. The engine’s first choice was e4.');
  const slight = verdict(START_FEN, 'a3 e5', losing(6), 'e4');
  assert.equal(slight.words, 'gives up a little');
  assert.equal(slight.caption, 'gives up a little. Bruno’s best answer is **e5**.');
});

test('captions for moves that fail', () => {
  const bad = cp(-400);
  const scholar = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
  const beforeScholar = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
  assert.equal(verdict(beforeScholar, 'Nf6 Qxf7#', mate(-1), 'g6', cp(0), 'b').caption, 'allows **Qxf7#**, which is checkmate.');
  assert.equal(verdict(scholar, 'Qf3 d6', cp(200), 'Qxf7#', mate(1)).words, 'misses mate');

  const backRank = '3r2k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1';
  const long = verdict(backRank, 'Ra2 Rd1#', mate(-1), 'h3');
  assert.equal(long.words, 'allows mate');
  assert.equal(verdict('3r2k1/5ppp/8/8/8/8/1r3PPP/R5K1 w - - 0 1', 'h3 Rd1+ Kh2 Rxf2', mate(-3), 'g3').caption, 'allows **Rd1+**, and mate follows in 3.');

  const hung = verdict('4k3/8/2p5/8/8/4N3/8/4K3 w - - 0 1', 'Nd5 cxd5', bad, 'Kd2');
  assert.equal(hung.caption, 'puts the knight where **cxd5** takes it for free.');
  assert.equal(hung.words, 'loses the knight');

  assert.equal(
    verdict('4k3/8/2p5/3p4/8/4N3/8/4K3 w - - 0 1', 'Nxd5 cxd5', bad, 'Kd2').caption,
    'takes a pawn, but after **cxd5** you are two pawns down.',
  );
  assert.equal(
    verdict('3rk3/8/8/8/3N4/8/8/3RK3 w - - 0 1', 'Ra1 Rxd4', bad, 'Kd2').caption,
    'takes the guard away from the knight on d4. **Rxd4** wins it.',
  );
  assert.equal(
    verdict('3rk3/8/8/8/3N4/8/P7/4K3 w - - 0 1', 'a3 Rxd4', bad, 'Nb3').caption,
    'leaves the knight on d4 under attack. **Rxd4** takes it.',
  );
  assert.equal(
    verdict(LESSON, 'Nxe5 Qd4 Qe2 Qxe5', bad, 'O-O').caption,
    'allows **Qd4**, which hits the knight on e5 and mate on f2 at once.',
  );
  assert.equal(
    verdict('4k3/8/8/3q4/8/7P/P7/R3K3 w - - 0 1', 'a3 Qd4 h4 Qxa1+', bad, 'Rd1').caption,
    'allows **Qd4**, and what follows costs you a rook.',
  );
});

test('a move that changes nothing in a lost position says so', () => {
  const v = verdict(game.moves[13].fen, 'Ng4 Nxg4 O-O Qd6', cp(-587), 'Qe2 Qxe5', cp(-443));
  assert.equal(v.words, 'still loses the knight');
  assert.equal(v.caption, 'The knight runs, but **Nxg4** takes it.');
});

test('words turn round for the opponent’s moves', () => {
  const fen = game.moves[12].fen;
  assert.equal(verdict(fen, 'Qd4 Qe2', cp(440), 'Qd4', cp(440)).words, 'best for Bruno');
  const off = verdict(fen, 'Qe7 Nf3', cp(-100), 'Qd4', cp(440));
  assert.equal(off.words, 'lets you off');
  assert.equal(off.caption, 'lets you off. Qd4 was stronger for Bruno.');
});
