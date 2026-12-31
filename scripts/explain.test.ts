import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playLine, START_FEN } from '../src/lib/chess.ts';
import type { Color, Score } from '../src/lib/types.ts';
import { diagnose, explain } from '../src/review/explain.ts';
import { PATTERNS } from '../src/review/patterns.ts';
import { standing } from '../src/review/score.ts';
import { mateThreat, threatsAfter } from '../src/review/threats.ts';
import { cp, gameFrom, mate, sampleRecord, ucis } from './sample.ts';

function review(sans: string, ply: number, color: Color, best: string, reply: string, after = cp(-300), before = cp(20)) {
  const moves = gameFrom(sans.split(' '));
  const fen = moves[ply - 1]?.fen ?? START_FEN;
  return explain({
    color,
    moves,
    ply,
    fen,
    before,
    after,
    drop: 30,
    bestLine: ucis(fen, best),
    replyLine: ucis(moves[ply].fen, reply),
    opponent: 'Bruno',
  });
}

/** Diagnoses any move from any position. */
function any(fen: string, move: string, reply: string, best = '', before: Score = cp(0), after: Score = cp(-300)) {
  const [uci, ...replyLine] = ucis(fen, `${move} ${reply}`);
  return diagnose({ fen, move: uci, before, after, drop: 25, bestLine: ucis(fen, best), replyLine, opponent: 'Bruno' })!;
}

test('the sample game gets its kinds, patterns and outcomes', () => {
  const [one, two, three] = sampleRecord().review!.moments;
  assert.deepEqual([one.kind, two.kind, three.kind], ['punished', 'punished', 'punished']);
  assert.equal(one.pattern, 'fork');
  assert.equal(one.happened, 'One move attacked two things: the knight on e5 and mate on f2.');
  assert.equal(one.lesson, 'Before you move, ask where their queen could hit two things at once.');
  assert.equal(one.playedOutcome, 'Down a knight for a pawn');
  assert.equal(one.betterOutcome, 'Even game');
  assert.equal(two.pattern, 'removed-guard');
  assert.equal(two.happened, 'Your bishop was guarding the pawn on b2.');
  assert.equal(two.betterOutcome, 'Still behind, but less');
  assert.equal(three.pattern, 'removed-guard');
  assert.equal(three.betterOutcome, 'Wins a rook for a knight');
});

test('there are twenty-two patterns in seven skills', () => {
  const all = Object.values(PATTERNS);
  assert.equal(all.length, 22);
  assert.equal(new Set(all.map((p) => p.skill)).size, 7);
  assert.equal(new Set(all.map((p) => p.name)).size, 22);
});

test('any move can be diagnosed, not only one from a game', () => {
  const fen = sampleRecord().moves[11].fen;
  const d = any(fen, 'd4', 'exd4 O-O Bg4', 'O-O Bd6');
  assert.equal(d.pattern, 'hung-piece');
  assert.equal(d.kind, 'punished');
  assert.equal(d.lossThing, 'a pawn');
  assert.equal(diagnose({ fen, move: 'a1a8', before: cp(0), after: cp(0), drop: 0, bestLine: [], replyLine: [] }), null);
});

test('a mate threat counts as the second target of a fork', () => {
  const fen = sampleRecord().moves[11].fen;
  const [, reply, ...ahead] = playLine(fen, ucis(fen, 'Nxe5 Qd4 Qe2 Qxe5'));
  assert.equal(mateThreat(reply.fen)?.san, 'Qxf2#');
  assert.deepEqual(
    threatsAfter(reply, ahead).map((t) => `${t.from}${t.to}${t.type ?? '#'}`),
    ['d4f2#', 'd4e5n'],
  );
  // No mate threat is looked for after a check.
  assert.equal(mateThreat('4k3/8/8/8/8/8/8/R3K2r w - - 0 1'), null);
});

test('the capture that matters decides the pattern after an even trade', () => {
  const [, two] = sampleRecord().review!.moments;
  assert.equal(two.title, 'Left the pawn on b2 unguarded');
  assert.deepEqual(two.refutationLine.length, 5);
});

test('kinds follow the order of the checks', () => {
  const missedMate = review('e4 e5 Qh5 Nc6 Bc4 Nf6 d3', 6, 'w', 'Qxf7#', 'Nxh5', cp(-500), mate(1));
  assert.equal(missedMate.kind, 'missed');
  assert.equal(missedMate.pattern, 'missed-mate');
  assert.equal(missedMate.betterOutcome, 'Checkmate');

  const walked = review('e4 e5 Qh5 Nc6 Bc4 Nf6', 5, 'b', 'g6 Qf3 Nf6', 'Qxf7#', mate(-1));
  assert.equal(walked.title, 'Allowed mate in one');
  assert.equal(walked.kind, 'punished');
  assert.equal(walked.happened, 'Qxf7# was checkmate.');
  assert.equal(walked.playedOutcome, 'Checkmate');

  const took = review('e4 e5 Nf3 Nc6 Nxe5 a6', 4, 'w', 'Bb5 a6 Ba4 Nf6', 'Nxe5 d4 Ng6 Nc3 Nf6');
  assert.match(took.problem, /Nxe5 takes a pawn, but Nxe5 takes back and you end up two pawns/);
  assert.equal(took.pattern, 'took-defended');
  assert.deepEqual(took.refutationLine, ['c6e5']);
  assert.equal(took.bestLine.length, 3);

  const free = review('e4 d5 a3 dxe4', 2, 'w', 'exd5 Nf6 Nf3 e6', 'e6 Nc3 Nf6');
  assert.equal(free.title, 'Missed a free pawn');
  assert.match(free.problem, /a3 walks past it\. Your opponent’s best answer is e6\.$/);
  assert.equal(free.kind, 'missed');
  assert.equal(free.betterOutcome, 'Wins a pawn');

  const quiet = review('e4 e5 a3', 2, 'w', 'Nf3 Nc6 Bb5', 'Nf6 Nc3 Nc6', cp(-100));
  assert.equal(quiet.kind, 'quiet');
  assert.equal(quiet.pattern, 'behind-in-development');
  assert.equal(quiet.happened, 'Your knight on g1 had still not moved.');
  assert.equal(quiet.playedOutcome, 'Bruno is better');
});

test('outcomes name a lost mate and a lost win', () => {
  const gone = review('e4 e5 a3', 2, 'w', 'Nf3 Nc6', 'Nf6 Nc3', cp(500), mate(3));
  assert.equal(gone.playedOutcome, 'The mate is gone');
  assert.equal(gone.betterOutcome, 'Mate in 3');
  const win = review('e4 e5 a3', 2, 'w', 'Nf3 Nc6', 'Nf6 Nc3', cp(100), cp(450));
  assert.equal(win.playedOutcome, 'The win is gone');
  assert.equal(win.betterOutcome, 'You’re winning');
});

test('how the position stands, in words', () => {
  const say = (score: Score) => standing(score, 'Bruno');
  assert.equal(say(cp(10)), 'Even');
  assert.equal(say(cp(60)), 'You’re slightly better');
  assert.equal(say(cp(-200)), 'Bruno is better');
  assert.equal(say(cp(-450)), 'Bruno is winning');
  assert.equal(say(mate(3)), 'You mate in 3');
  assert.equal(say(mate(-2)), 'Bruno mates in 2');
  assert.equal(standing(cp(0), 'Bruno', 'stalemate'), 'Stalemate');
});
