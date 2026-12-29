import { moveLabel, other, PIECE_NAME, playLine, START_FEN, type Step } from '../lib/chess.ts';
import type { Color, Moment, MoveRecord } from '../lib/types.ts';

export type Mode = 'why' | 'better';

export interface WalkStep {
  san: string;
  uci: string;
  fen: string;
  /** Numbered move, such as "4… Qd5". */
  label: string;
  /** What is happening on the board, in plain words. */
  status: string;
}

export interface Walkthrough {
  /** Position before the mistake. */
  start: string;
  why: WalkStep[];
  better: WalkStep[];
}

export const moveNumber = (ply: number) => Math.floor(ply / 2) + 1;

/** The two lines to replay for a mistake, each starting with the move that gives it its name. */
export function buildWalkthrough(moves: MoveRecord[], moment: Moment, color: Color): Walkthrough {
  const start = moves[moment.ply - 1]?.fen ?? START_FEN;
  const opponent = other(color) === 'w' ? 'White' : 'Black';
  const actualReply = moves[moment.ply + 1];

  const narrate = (mode: Mode, steps: Step[], index: number, label: string): string => {
    const { move, san, uci } = steps[index];
    const mine = index % 2 === 0;
    if (index === 0) return mode === 'why' ? `You played ${label}` : `Better was ${label}`;
    if (san.endsWith('#')) return `${mine ? 'You deliver' : `${opponent} delivers`} checkmate with ${label}`;
    if (mode === 'why' && index === 1) {
      const severe = moment.tag === 'Blunder' || steps.some((step, i) => i % 2 === 1 && step.move.captured);
      if (uci === actualReply?.uci) return `${opponent} ${severe ? 'punished it with' : 'replied'} ${label}`;
      const missed = actualReply ? ` (in the game: ${actualReply.san})` : '';
      return `${opponent} ${severe ? 'can punish it with' : 'does best with'} ${label}${missed}`;
    }
    if (move.captured) {
      const taken = PIECE_NAME[move.captured];
      return mine ? `You take the ${taken} with ${label}` : `${opponent} takes your ${taken} with ${label}`;
    }
    if (san.endsWith('+')) return `${mine ? 'You give' : `${opponent} gives`} check with ${label}`;
    return mine ? `You continue ${label}` : `${opponent} ${index === 1 ? 'replies' : 'continues'} ${label}`;
  };

  const walk = (mode: Mode, ucis: string[]) =>
    playLine(start, ucis).map((step, index, steps) => {
      const label = `${moveLabel(moment.ply + index)} ${step.san}`;
      return { san: step.san, uci: step.uci, fen: step.fen, label, status: narrate(mode, steps, index, label) };
    });

  return {
    start,
    why: walk('why', [moves[moment.ply].uci, ...moment.refutationLine]),
    better: walk('better', moment.bestLine),
  };
}
