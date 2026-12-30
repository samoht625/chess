import type { Chess, Move, Square } from 'chess.js';
import { other, piecesOf, VALUE, type BoardPiece } from '../lib/chess.ts';
import type { Color } from '../lib/types.ts';
import { exchange, positionKey, type Position, type Traits } from './glance.ts';
import { skillOf, type Persona } from './persona.ts';

const file = (square: Square) => square.charCodeAt(0) - 97;
const rank = (square: Square, color: Color) => (color === 'w' ? Number(square[1]) : 9 - Number(square[1]));
const distance = (a: Square, b: Square) => Math.max(Math.abs(file(a) - file(b)), Math.abs(Number(a[1]) - Number(b[1])));
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const centre = (square: Square) => 1 - (Math.abs(file(square) - 3.5) + Math.abs(Number(square[1]) - 4.5)) / 7;

/** What a player reads from the board and the last few moves. */
export interface Instinct {
  position: Position;
  persona: Persona;
  skill: number;
  pieces: BoardPiece[];
  lead: number;
  /** 1 with every piece on the board, 0 in a bare endgame. */
  phase: number;
  king: Square;
  enemyKing: Square;
  queens: boolean;
  /** Where the mover's recent play has been heading. */
  plan: Square | null;
  /** Wing the mover's pawns have been advancing on: -1 queenside, 1 kingside. */
  storm: number;
  /** The mover's pawns the last move put under attack. */
  pressed: Square[];
  /** Whether the mover's king is short of breathing room. */
  cramped: boolean;
  cache: Map<string, number>;
  lures: Map<string, number>;
}

export function readInstinct(position: Position, persona: Persona): Instinct {
  const { color, board, history } = position;
  const enemy = other(color);
  const pieces = piecesOf(board.fen());
  let lead = 0;
  let material = 0;
  for (const piece of pieces) {
    lead += VALUE[piece.type] * (piece.color === color ? 1 : -1);
    if (piece.type !== 'p') material += VALUE[piece.type];
  }
  const king = pieces.find((p) => p.type === 'k' && p.color === color)!.square;
  const enemyKing = pieces.find((p) => p.type === 'k' && p.color === enemy)!.square;
  const own = history.filter((move) => move.color === color).slice(-4);
  const active = own.filter((move) => move.piece !== 'k' && !move.san.startsWith('O'));
  let plan: Square | null = null;
  if (active.length >= 2) {
    const f = Math.round(active.reduce((sum, move) => sum + file(move.to), 0) / active.length);
    const r = Math.round(active.reduce((sum, move) => sum + Number(move.to[1]), 0) / active.length);
    plan = ('abcdefgh'[f] + r) as Square;
  }
  const pushes = history.filter((move) => move.color === color && move.piece === 'p' && !move.captured).slice(-3);
  const wings = pushes.map((move) => (file(move.to) <= 2 ? -1 : file(move.to) >= 5 ? 1 : 0));
  const storm = wings.filter((w) => w === 1).length >= 2 ? 1 : wings.filter((w) => w === -1).length >= 2 ? -1 : 0;
  const pressed: Square[] = [];
  const last = position.last;
  if (last) {
    for (const piece of pieces) {
      if (piece.color !== color || piece.type !== 'p') continue;
      if (board.attackers(piece.square, enemy).includes(last.to) && exchange(board, piece.square, enemy) > 0) pressed.push(piece.square);
    }
  }
  const shield = pieces.filter((p) => p.color === color && p.type === 'p' && distance(p.square, king) === 1 && rank(p.square, color) === 2).length;
  return {
    position,
    persona,
    skill: skillOf(persona.elo),
    pieces,
    lead,
    phase: clamp((material - 14) / 40, 0, 1),
    king,
    enemyKing,
    queens: pieces.some((p) => p.type === 'q' && p.color === enemy),
    plan,
    storm,
    pressed,
    cramped: rank(king, color) === 1 && shield >= 2,
    cache: new Map(),
    lures: new Map(),
  };
}

function passed(instinct: Instinct, square: Square): boolean {
  const { color } = instinct.position;
  return !instinct.pieces.some(
    (p) => p.color !== color && p.type === 'p' && Math.abs(file(p.square) - file(square)) <= 1 && rank(p.square, color) > rank(square, color),
  );
}

function openFile(instinct: Instinct, f: number): number {
  const pawns = instinct.pieces.filter((p) => p.type === 'p' && file(p.square) === f);
  if (!pawns.length) return 1;
  return pawns.some((p) => p.color === instinct.position.color) ? 0 : 0.6;
}

/** How readily a player notices this move, from 0 (easy to overlook) to 1 (jumps out). */
export function visibility(instinct: Instinct, move: Move, t: Traits): number {
  const { position, persona } = instinct;
  const { color, last } = position;
  let seen = 0.5;
  if (move.captured) seen += 0.25;
  if (t.check) seen += 0.2;
  if (t.threat) seen += 0.1;
  const forward = rank(move.to, color) - rank(move.from, color);
  if (forward < 0 && move.piece !== 'k') seen -= 0.2;
  if (forward > 0) seen += 0.05;
  if (distance(move.from, move.to) >= 5 && move.piece !== 'r') seen -= 0.12;
  if (move.piece === 'n' && !move.captured) seen -= 0.05;
  if (last) {
    const near = Math.min(distance(move.to, last.to), distance(move.from, last.to));
    seen += (near <= 2 ? 0.15 : near >= 5 ? -0.15 : 0) * (0.5 + persona.focus);
  }
  if (position.lastOwn?.to === move.from) seen += 0.1;
  return clamp(seen, 0, 1);
}

/**
 * How natural a move feels to this player, roughly from -2 to 2.
 * `score` is the position's value from the mover's side.
 */
export function natural(instinct: Instinct, move: Move, t: Traits, score: number): number {
  const key = move.from + move.to + (move.promotion ?? '');
  const cached = instinct.cache.get(key);
  if (cached !== undefined) return cached;
  const { position, persona, skill, phase, lead } = instinct;
  const { color } = position;
  const novice = 1 - skill;
  const forward = rank(move.to, color) - rank(move.from, color);
  const placed = move.promotion ?? move.piece;
  let feel = 0;

  // Forcing moves catch every eye, and beginners' most of all.
  const drive = 0.35 + 0.45 * novice + 0.35 * persona.aggression;
  if (t.check) feel += 0.5 * drive;
  if (t.threat) feel += 0.35 * drive;
  if (move.captured) {
    const trade = Math.abs(VALUE[move.captured] - VALUE[move.piece]) <= 1 && t.risk > 0;
    if (trade) {
      const ahead = clamp(lead / 4, -1, 1);
      feel += 0.25 * novice + 0.4 * persona.trading + 0.6 * ahead * (0.5 + skill);
    } else feel += 0.35 * drive + (t.gain > 0 ? 0.3 : 0);
  }

  // Attention follows the action and the plan already under way.
  feel += (visibility(instinct, move, t) - 0.5) * (0.5 + 0.7 * novice);
  if (instinct.plan && move.piece !== 'k' && phase > 0.2) {
    const d = distance(move.to, instinct.plan);
    feel += (d <= 2 ? 0.3 : d >= 5 ? -0.25 : 0) * (0.6 + 0.6 * persona.focus);
  }

  const towardKing = distance(move.from, instinct.enemyKing) - distance(move.to, instinct.enemyKing);
  if (phase > 0.3 && move.piece !== 'k' && move.piece !== 'p') {
    feel += clamp(towardKing, -2, 2) * 0.15 * (0.4 + persona.aggression + 0.4 * novice);
  }

  switch (placed) {
    case 'p': {
      const f = file(move.from);
      const to = rank(move.to, color);
      if (passed(instinct, move.to)) feel += (0.3 + 0.15 * (to - 3)) * (1.3 - phase) * (0.6 + 0.6 * skill);
      if (instinct.storm && (instinct.storm > 0 ? f >= 5 : f <= 2)) feel += 0.35 * (1 + 0.5 * persona.aggression);
      if (phase > 0.4 && distance(move.from, instinct.king) === 1 && rank(instinct.king, color) === 1) {
        // Luft is a habit; loosening the whole shield is not.
        if (instinct.cramped && (f === 0 || f === 7) && forward === 1) feel += 0.25 + 0.3 * novice - 0.2 * persona.aggression;
        else feel -= 0.35 * (1 - 0.5 * persona.aggression);
      }
      if (!move.captured && phase > 0.5 && position.moveNumber <= 14) {
        if ((f === 0 || f === 7) && forward === 1) feel += 0.3 * novice;
        if (f >= 2 && f <= 5) feel += 0.2;
      }
      if (phase < 0.3) feel += 0.2;
      break;
    }
    case 'n':
    case 'b': {
      feel += (centre(move.to) - centre(move.from)) * 1.2;
      const home = rank(move.from, color) === 1 && !position.trail.get(move.from)?.moves;
      if (home && phase > 0.5) feel += 0.5;
      if (placed === 'n' && (file(move.to) === 0 || file(move.to) === 7)) feel -= 0.35 * (0.4 + skill);
      if (placed === 'n' && rank(move.to, color) >= 5 && position.board.isAttacked(move.to, color)) feel += 0.25 * skill;
      if (forward < 0 && !move.captured && !position.hanging.has(move.from)) feel -= 0.25 * novice;
      break;
    }
    case 'r': {
      const from = openFile(instinct, file(move.from));
      const to = openFile(instinct, file(move.to));
      feel += (to - from) * 0.6 * (0.4 + skill);
      if (rank(move.to, color) === 7 && rank(move.from, color) !== 7) feel += 0.4;
      if (position.canCastle && !move.captured) feel -= 0.6;
      break;
    }
    case 'q': {
      if (position.moveNumber <= 10 && phase > 0.6) feel += novice > 0.75 ? 0.15 : -0.4;
      if (forward > 0) feel += 0.15 * novice;
      if (phase < 0.3 && t.check && lead >= 5) feel -= 0.2;
      break;
    }
    case 'k': {
      if (move.san.startsWith('O')) feel += 1.2;
      else if (phase > 0.4 && instinct.queens) {
        if (!position.board.isCheck()) feel -= 0.5 + 0.3 * Math.max(0, -persona.aggression);
        if (position.canCastle) feel -= 0.6;
      } else if (phase < 0.35) {
        feel += (centre(move.to) - centre(move.from)) * 1.5 * (0.5 + skill);
        if (lead >= 5) feel += 0.15 * clamp(towardKing, -1, 1);
      }
      break;
    }
    default: {
      const never: never = placed;
      throw new Error(`Unknown piece ${never}`);
    }
  }

  if (move.promotion === 'q') feel += 1.5;
  else if (move.promotion) feel -= 2;
  // With a big lead, people make progress instead of marking time.
  if (lead >= 5 && score >= 400 && phase < 0.4) {
    if (move.piece === 'p' || move.captured) feel += 0.5;
    else if (move.piece !== 'k' && !t.check) feel -= 0.3;
  }
  if (instinct.pressed.includes(move.from)) feel += 0.4;

  // Shuffling the same piece back and forth feels pointless.
  const recent = position.history.filter((m) => m.color === color).slice(-3);
  if (!move.captured && !t.check && recent.some((m) => m.from === move.to && m.to === move.from)) feel -= 0.6;

  const repeats = position.seen.get(positionKey(move.after)) ?? 0;
  if (repeats) {
    const want = clamp(-score / 150, -1, 1) + (persona.drawish - 0.5) * 0.6;
    feel += want * (repeats >= 2 ? 1.2 : 0.5);
  }

  instinct.cache.set(key, feel);
  return feel;
}

/** How tempting an error is, as a multiplier around 1. */
export function lure(instinct: Instinct, move: Move, t: Traits, after: Chess): number {
  const key = move.from + move.to + (move.promotion ?? '');
  const cached = instinct.lures.get(key);
  if (cached !== undefined) return cached;
  const { position, persona, skill } = instinct;
  const novice = 1 - skill;
  let pull = 1;
  // Greed: grabbing a pawn or a piece that was bait.
  if (move.captured) pull *= 1.3 + 0.6 * novice + 0.3 * persona.trading;
  if (t.check) pull *= 1.2 + 0.4 * novice + 0.3 * Math.max(0, persona.aggression);
  if (t.threat) pull *= 1.15 + 0.3 * novice;
  // Tunnel vision: carrying on with one's own idea.
  if (instinct.plan && distance(move.to, instinct.plan) <= 2) pull *= 1.15 + 0.3 * persona.focus;
  if (position.lastOwn?.to === move.from) pull *= 1.15;
  // Overlooking what the last move threatened.
  const last = position.last;
  if (last && position.hanging.size && !position.hanging.has(move.from) && move.to !== last.to) pull *= 1.2 + 0.5 * novice;
  if (instinct.pressed.length && !instinct.pressed.includes(move.from)) pull *= 1.2;
  // Moving a defender away.
  if (!move.captured && move.piece !== 'k') {
    after.load(move.after, { skipValidation: true });
    const enemy = other(position.color);
    for (const piece of instinct.pieces) {
      if (piece.color !== position.color || piece.type === 'k' || piece.square === move.from) continue;
      if (position.hanging.has(piece.square)) continue;
      if (!position.board.attackers(piece.square, position.color).includes(move.from)) continue;
      if (after.isAttacked(piece.square, enemy) && exchange(after, piece.square, enemy) > 0) {
        pull *= 1.25 + 0.4 * novice;
        break;
      }
    }
  }
  // Stronger players' errors are more often quiet misjudgements.
  if (!move.captured && !t.check && !t.threat) pull *= 0.8 + 0.5 * skill;
  pull = Math.max(0.2, pull);
  instinct.lures.set(key, pull);
  return pull;
}
