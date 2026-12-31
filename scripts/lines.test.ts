import assert from 'node:assert/strict';
import { test } from 'node:test';
import { START_FEN } from '../src/lib/chess.ts';
import { MAX_LINE } from '../src/review/config.ts';
import * as N from '../src/review/lines.ts';

const line = N.makeLine('played', START_FEN, [], ['e2e4', 'e7e5', 'g1f3']);
const moves = (nav: N.Nav) => nav.line.moves.map((m) => m.san).join(' ');

test('stepping moves one at a time and stops at both ends', () => {
  let nav = N.open(line, 0);
  assert.equal(N.back(nav).at, 0);
  nav = N.forward(N.forward(nav));
  assert.equal(nav.at, 2);
  assert.equal(N.back(nav).at, 1);
  assert.equal(N.seek(nav, 99).at, 3);
  assert.equal(N.fenOf(N.reset(nav)), START_FEN);
});

test('playing the next move follows the line', () => {
  const nav = N.play(N.open(line, 1), 'e7e5');
  assert.equal(nav.line, line);
  assert.equal(nav.at, 2);
  assert.equal(N.exploring(nav), false);
});

test('any other move branches, and coming back restores the line and step', () => {
  let nav = N.play(N.open(line, 1), 'c7c5');
  assert.equal(nav.line.kind, 'yours');
  assert.equal(moves(nav), 'e4 c5');
  assert.deepEqual(nav.line.moves.map((m) => m.by), ['line', 'user']);
  nav = N.play(nav, 'g1f3', 'engine');
  assert.equal(moves(nav), 'e4 c5 Nf3');
  const back = N.leave(nav);
  assert.equal(back.line, line);
  assert.equal(back.at, 1);
  assert.equal(back.left, null);
  // The same branch again brings back what he had played.
  assert.equal(moves(N.play(back, 'c7c5')), 'e4 c5 Nf3');
  assert.equal(moves(N.play(back, 'd7d5')), 'e4 d5');
});

test('stepping back inside his own line keeps the moves ahead until he plays another', () => {
  let nav = N.play(N.play(N.open(line, 0), 'd2d4'), 'd7d5');
  nav = N.back(nav);
  assert.equal(moves(nav), 'd4 d5');
  assert.equal(N.play(nav, 'd7d5').at, 2);
  nav = N.play(nav, 'g8f6');
  assert.equal(moves(nav), 'd4 Nf6');
  assert.equal(N.leave(nav).at, 0);
});

test('switching lines opens the other at its first move', () => {
  const other = N.makeLine('better', START_FEN, [], ['d2d4']);
  const nav = N.switchTo(N.play(N.open(line, 1), 'c7c5'), other);
  assert.equal(nav.line, other);
  assert.equal(nav.at, 1);
  assert.equal(nav.left, null);
});

test('a branch from the game is anchored where he left it', () => {
  const game = N.gameLine(['e2e4', 'e7e5', 'g1f3']);
  const nav = N.play(N.open(game, 2), 'f1c4');
  assert.equal(nav.line.anchor, game.moves[1].fen);
  assert.deepEqual(N.pathAt(nav.line, nav.at), ['e2e4', 'e7e5', 'f1c4']);
  assert.equal(N.leave(nav).at, 2);
  assert.equal(N.play(N.open(game, 2), 'g1f3').line.kind, 'game');
});

test('exploring can start with given moves', () => {
  const nav = N.explore(N.open(line, 0), ['e2e4', 'c7c5'], ['user', 'engine']);
  assert.equal(nav.line.kind, 'yours');
  assert.equal(nav.at, 2);
});

test('a line ends at checkmate and at the longest length', () => {
  const mated = N.explore(N.open(line, 0), ['f2f3', 'e7e5', 'g2g4', 'd8h4'], []);
  assert.equal(N.canGoOn(mated), false);
  assert.equal(N.play(mated, 'e2e4'), mated);

  let nav = N.open(line, 0);
  const shuffle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  for (let i = 0; i < MAX_LINE + 5; i++) nav = N.play(nav, shuffle[i % 4]);
  assert.equal(nav.line.moves.length, MAX_LINE);
  assert.equal(N.isFull(nav), true);
  assert.equal(N.back(nav).at, MAX_LINE - 1);
});
