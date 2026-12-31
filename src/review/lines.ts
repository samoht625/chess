import { playLine, START_FEN, type Step } from '../lib/chess.ts';
import { MAX_LINE } from './config.ts';
import { endOf } from './score.ts';

export type LineKind = 'played' | 'better' | 'yours' | 'game';

/** Who put a move on the line: the stored line or game, the player's hand, or the engine. */
export type Origin = 'line' | 'user' | 'engine';

export interface LineMove extends Step {
  by: Origin;
}

export interface Line {
  kind: LineKind;
  /** The position the line starts from. */
  anchor: string;
  /** UCI moves from the start of the game to the anchor. */
  path: string[];
  moves: LineMove[];
}

export interface Cursor {
  line: Line;
  /** Number of moves of the line on the board. */
  at: number;
}

/** What the board shows: a cursor, and while exploring, the cursor he left. */
export interface Nav extends Cursor {
  left: Cursor | null;
  /** The last line of his own, kept after he leaves it. */
  kept: Line | null;
}

export const LINE_NAME: Record<LineKind, string> = { played: 'Your move', better: 'Better', yours: 'Your try', game: 'Game' };

export function makeLine(kind: LineKind, anchor: string, path: string[], ucis: string[], by: Origin = 'line'): Line {
  return { kind, anchor, path, moves: playLine(anchor, ucis).map((step) => ({ ...step, by })) };
}

export const gameLine = (ucis: string[]) => makeLine('game', START_FEN, [], ucis);

export const open = (line: Line, at: number, kept: Line | null = null): Nav => ({
  line,
  at: clamp(line, at),
  left: null,
  kept,
});

const clamp = (line: Line, at: number) => Math.max(0, Math.min(line.moves.length, at));

export const fenAt = (line: Line, at: number) => (at > 0 ? line.moves[at - 1].fen : line.anchor);
export const fenOf = ({ line, at }: Cursor) => fenAt(line, at);
export const moveOf = ({ line, at }: Cursor): LineMove | undefined => line.moves[at - 1];
export const nextOf = ({ line, at }: Cursor): LineMove | undefined => line.moves[at];
/** UCI moves from the start of the game to the position `at` moves into the line. */
export const pathAt = (line: Line, at: number) => [...line.path, ...line.moves.slice(0, at).map((move) => move.uci)];
/** Ply of the position shown, counted from the start of the game. */
export const plyOfCursor = ({ line, at }: Cursor) => line.path.length + at;

export const exploring = (nav: Nav) => nav.line.kind === 'yours';
export const atEnd = ({ line, at }: Cursor) => at >= line.moves.length;
export const isFull = ({ line, at }: Cursor) => line.kind === 'yours' && at >= MAX_LINE;
/** Whether another move can be added here. */
export const canGoOn = (cursor: Cursor) => !isFull(cursor) && endOf(fenOf(cursor)) === null;

export const seek = (nav: Nav, at: number): Nav => ({ ...nav, at: clamp(nav.line, at) });
export const back = (nav: Nav) => seek(nav, nav.at - 1);
export const forward = (nav: Nav) => seek(nav, nav.at + 1);
export const reset = (nav: Nav) => seek(nav, 0);

/** A new line of his own: the moves up to the cursor, then `ucis`. */
function branch(nav: Nav, ucis: string[], by: Origin[]): Nav {
  const { line, at } = nav;
  const base: Line =
    line.kind === 'game'
      ? { kind: 'yours', anchor: fenOf(nav), path: pathAt(line, at), moves: [] }
      : { ...line, kind: 'yours', moves: line.moves.slice(0, at) };
  const added = playLine(fenOf(nav), ucis.slice(0, Math.max(0, MAX_LINE - base.moves.length))).map((step, i) => ({
    ...step,
    by: by[i] ?? 'engine',
  }));
  if (!added.length) return nav;
  let moves = [...base.moves, ...added];
  // Playing the same move off the same point again brings back the rest of the line he had.
  const { kept } = nav;
  if (kept && !exploring(nav) && kept.anchor === base.anchor && kept.path.length === base.path.length) {
    if (kept.moves.length > moves.length && moves.every((move, i) => kept.moves[i].uci === move.uci)) moves = kept.moves;
  }
  return {
    line: { ...base, moves },
    at: base.moves.length + added.length,
    left: nav.left ?? { line, at },
    kept: nav.kept,
  };
}

/** Plays a move on the board. The next move of the line advances it; any other starts or changes his own line. */
export function play(nav: Nav, uci: string, by: Origin = 'user'): Nav {
  if (nextOf(nav)?.uci === uci) return forward(nav);
  if (!canGoOn(nav)) return nav;
  return branch(nav, [uci], [by]);
}

/** Starts exploring from here with these moves, even when the first is next on the line. */
export function explore(nav: Nav, ucis: string[], by: Origin[]): Nav {
  if (exploring(nav) && ucis.length === 1) return play(nav, ucis[0], by[0]);
  if (endOf(fenOf(nav)) !== null) return nav;
  return branch(nav, ucis, by);
}

/** Restores the line and the step he left. */
export function leave(nav: Nav): Nav {
  if (!nav.left) return nav;
  return { ...nav.left, left: null, kept: nav.line };
}

/** Puts another line on the board at its first move. */
export const switchTo = (nav: Nav, line: Line, at = 1): Nav => open(line, at, exploring(nav) ? nav.line : nav.kept);
