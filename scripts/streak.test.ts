import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extendStreak, NO_STREAK, pacificDay, streakStatus } from '../src/lib/streak.ts';

const at = (iso: string) => Date.parse(iso);

test('days follow Pacific Time in winter and summer', () => {
  assert.equal(pacificDay(at('2026-12-29T07:59:00Z')), '2026-12-28'); // 23:59 PST
  assert.equal(pacificDay(at('2026-12-29T08:00:00Z')), '2026-12-29'); // 00:00 PST
  assert.equal(pacificDay(at('2026-07-01T06:59:00Z')), '2026-06-30'); // 23:59 PDT
  assert.equal(pacificDay(at('2026-07-01T07:00:00Z')), '2026-07-01'); // 00:00 PDT
});

test('one game a day extends the streak and extra games do not', () => {
  let streak = extendStreak(NO_STREAK, at('2026-12-30T20:00:00Z'));
  assert.equal(streak.count, 1);
  streak = extendStreak(streak, at('2026-12-31T05:00:00Z')); // still Dec 30 in Pacific Time
  assert.equal(streak.count, 1);
  assert.equal(streakStatus(streak, at('2026-12-31T20:00:00Z')).state, 'pending');
  streak = extendStreak(streak, at('2026-12-31T20:00:00Z'));
  streak = extendStreak(streak, at('2027-01-01T20:00:00Z'));
  assert.deepEqual(streakStatus(streak, at('2027-01-01T21:00:00Z')), { count: 3, best: 3, state: 'secured' });
});

test('a missed day resets to zero, then one, and keeps the best', () => {
  const streak = { count: 5, best: 5, lastDay: '2026-03-01' };
  assert.equal(streakStatus(streak, at('2026-03-03T20:00:00Z')).count, 0);
  assert.deepEqual(extendStreak(streak, at('2026-03-03T20:00:00Z')), { count: 1, best: 5, lastDay: '2026-03-03' });
});

test('clock changes do not break a streak', () => {
  for (const [saturday, sunday, monday] of [
    ['2026-03-08T07:30:00Z', '2026-03-09T06:30:00Z', '2026-03-09T07:30:00Z'], // spring forward
    ['2026-11-01T06:30:00Z', '2026-11-02T07:30:00Z', '2026-11-02T08:30:00Z'], // fall back
  ]) {
    let streak = extendStreak(NO_STREAK, at(saturday));
    streak = extendStreak(streak, at(sunday));
    streak = extendStreak(streak, at(monday));
    assert.equal(streak.count, 3);
  }
});
