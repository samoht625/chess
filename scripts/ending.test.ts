import assert from 'node:assert/strict';
import { test } from 'node:test';
import { endingText, kingMarks, resultEmblem, reviewLabel } from '../src/lib/ending.ts';
import type { EndReason, Moment, MoveRecord, Outcome, Review } from '../src/lib/types.ts';

// Fool's mate: Black has mated the white king on e1.
const MATED = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';

const marks = (user: 'w' | 'b', outcome: Outcome, reason: EndReason) =>
  Object.fromEntries(kingMarks(MATED, user, { outcome, reason }).map(({ square, tone, emblem }) => [square, `${tone} ${emblem}`]));

test('the kings show who won and how', () => {
  const mate = { e1: 'mated mate', e8: 'winner crown' };
  assert.deepEqual(marks('w', 'loss', 'checkmate'), mate);
  assert.deepEqual(marks('b', 'win', 'checkmate'), mate);
  assert.deepEqual(marks('w', 'win', 'timeout'), { e1: 'winner crown', e8: 'fallen clock' });
  assert.deepEqual(marks('b', 'loss', 'resignation'), { e1: 'winner crown', e8: 'fallen flag' });
  assert.deepEqual(marks('w', 'draw', 'stalemate'), { e1: 'draw half', e8: 'draw half' });
});

test('the result names the outcome, the reason and the length', () => {
  const text = (outcome: Outcome, reason: EndReason, plies: number) => {
    const { title, detail } = endingText({ outcome, reason, elo: 1400, moves: Array<MoveRecord>(plies) });
    return `${title} ${detail}`;
  };
  assert.equal(text('win', 'checkmate', 67), 'You won! by checkmate · 34 moves');
  assert.equal(text('loss', 'checkmate', 68), 'Checkmate by Stockfish 1400 · 34 moves');
  assert.equal(text('loss', 'timeout', 1), 'You lost on time · 1 move');
  assert.equal(text('loss', 'resignation', 0), 'You lost by resignation · 0 moves');
  assert.equal(text('draw', 'repetition', 40), 'Draw by threefold repetition · 20 moves');
  assert.equal(resultEmblem({ outcome: 'win', reason: 'timeout' }), 'crown');
  assert.equal(resultEmblem({ outcome: 'loss', reason: 'timeout' }), 'clock');
});

test('the review button counts the mistakes once they are known', () => {
  const review = (count: number): Review => ({ version: 2, moments: Array<Moment>(count), scores: [], accuracy: 90 });
  assert.equal(reviewLabel(undefined, false), 'Review mistakes');
  assert.equal(reviewLabel(undefined, true), 'Review game');
  assert.equal(reviewLabel(review(3), false), 'Review 3 mistakes');
  assert.equal(reviewLabel(review(1), false), 'Review 1 mistake');
  assert.equal(reviewLabel(review(0), false), 'Review game');
});
