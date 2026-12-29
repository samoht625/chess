import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chess } from 'chess.js';
import { START_FEN, toUci } from '../src/lib/chess.ts';
import type { Color, MoveRecord, Score } from '../src/lib/types.ts';
import { explain } from '../src/review/explain.ts';
import { buildWalkthrough } from '../src/review/walkthrough.ts';

function game(sans: string): MoveRecord[] {
  const chess = new Chess();
  return sans.split(' ').map((san) => {
    const move = chess.move(san);
    return { san: move.san, uci: toUci(move), fen: chess.fen(), clock: 500_000, spent: 5000 };
  });
}

const cp = (value: number): Score => ({ cp: value, mate: null });

function review(sans: string, ply: number, color: Color, best: string, reply: string, after = cp(-300)) {
  const moves = game(sans);
  const fen = moves[ply - 1]?.fen ?? START_FEN;
  const line = (from: string, text: string) => {
    const chess = new Chess(from);
    return text.split(' ').map((san) => toUci(chess.move(san)));
  };
  const moment = explain({
    color,
    moves,
    ply,
    fen,
    before: cp(20),
    after,
    drop: 30,
    bestLine: line(fen, best),
    replyLine: line(moves[ply].fen, reply),
  });
  return { moment, walkthrough: buildWalkthrough(moves, moment, color) };
}

const labels = (steps: { label: string }[]) => steps.map((step) => step.label);

test('the replay shows the refutation from the text, not what happened in the game', () => {
  const { moment, walkthrough } = review('e4 e5 Nf3 Nc6 Nxe5 a6', 4, 'w', 'Bb5 a6 Ba4 Nf6', 'Nxe5 d4 Ng6 Nc3 Nf6');
  assert.match(moment.problem, /Nxe5 takes a pawn, but Nxe5 takes back and you end up two pawns/);
  assert.deepEqual(labels(walkthrough.why), ['3. Nxe5', '3… Nxe5']);
  assert.equal(walkthrough.why[0].status, 'You played 3. Nxe5');
  assert.equal(walkthrough.why[1].status, 'Black can punish it with 3… Nxe5 (in the game: a6)');
  assert.deepEqual(labels(walkthrough.better), ['3. Bb5', '3… a6', '4. Ba4']);
  assert.equal(walkthrough.better[0].status, 'Better was 3. Bb5');
});

test('a punishment the opponent found is told as what happened', () => {
  const { walkthrough } = review('e4 e5 Nf3 Nc6 Nxe5 Nxe5', 4, 'w', 'Bb5 a6 Ba4', 'Nxe5 d4 Ng6');
  assert.equal(walkthrough.why[1].status, 'Black punished it with 3… Nxe5');
});

test('a mate is replayed to the end, for Black too', () => {
  const { moment, walkthrough } = review('e4 e5 Qh5 Nc6 Bc4 Nf6', 5, 'b', 'g6 Qf3 Nf6', 'Qxf7#', { cp: 0, mate: -1 });
  assert.equal(moment.title, 'Allowed mate in one');
  assert.deepEqual(labels(walkthrough.why), ['3… Nf6', '4. Qxf7#']);
  assert.equal(walkthrough.why[1].status, 'White delivers checkmate with 4. Qxf7#');
});

test('a missed chance still names the reply that the replay shows', () => {
  const { moment, walkthrough } = review('e4 d5 a3 dxe4', 2, 'w', 'exd5 Nf6 Nf3 e6', 'e6 Nc3 Nf6');
  assert.equal(moment.title, 'Missed a free pawn');
  assert.match(moment.problem, /a3 walks past it\. Your opponent’s best answer is e6\.$/);
  assert.equal(walkthrough.why[1].san, 'e6');
});
