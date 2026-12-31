import type { Kind, PatternId } from '../lib/types.ts';

export type Skill =
  | 'Seeing their threats'
  | 'Piece safety'
  | 'Taking your chances'
  | 'King safety'
  | 'Opening play'
  | 'Planning'
  | 'Endgames';

export type PatternIcon = 'eye' | 'fork' | 'shield' | 'target' | 'tower' | 'rise' | 'compass' | 'king';

export interface Pattern {
  name: string;
  /** What several of them are called when counted over games. */
  counted: string;
  skill: Skill;
  icon: PatternIcon;
  kind: Kind;
  /** `{piece}` is filled in for the game. */
  habit: string;
}

const CHECKS = 'Before you move, look at every check they get.';
const IMPROVE = 'With no tactics around, improve your least active piece.';

const pattern = (name: string, skill: Skill, icon: PatternIcon, kind: Kind, habit: string, counted = name): Pattern => ({
  name,
  counted,
  skill,
  icon,
  kind,
  habit,
});

export const PATTERNS: Record<PatternId, Pattern> = {
  'walked-into-mate': pattern('Walked into mate', 'Seeing their threats', 'eye', 'punished', CHECKS),
  fork: pattern(
    'Fork',
    'Seeing their threats',
    'fork',
    'punished',
    'Before you move, ask where their {piece} could hit two things at once.',
    'Forks',
  ),
  'missed-their-tactic': pattern(
    'Missed their tactic',
    'Seeing their threats',
    'eye',
    'punished',
    'Follow their checks and captures one move further than feels needed.',
  ),
  'allowed-check': pattern('Allowed a strong check', 'Seeing their threats', 'eye', 'quiet', CHECKS),
  'piece-chased': pattern(
    'Piece chased off',
    'Seeing their threats',
    'eye',
    'quiet',
    'Before you pick a square, check what can chase you off it.',
  ),
  'hung-piece': pattern(
    'Hung a piece',
    'Piece safety',
    'shield',
    'punished',
    'Before you let go of a piece, count who attacks its square and who defends it.',
  ),
  'took-defended': pattern('Took a defended piece', 'Piece safety', 'shield', 'punished', 'Before you capture, count what takes back.'),
  'removed-guard': pattern('Removed the guard', 'Piece safety', 'shield', 'punished', 'Before you move a piece, check what it protects.'),
  'ignored-threat': pattern('Ignored a threat', 'Piece safety', 'shield', 'punished', 'After each of their moves, ask what it attacks.'),
  'opened-line': pattern('Opened a line', 'Piece safety', 'shield', 'punished', 'Before you move a piece, look at what stood behind it.'),
  'missed-mate': pattern(
    'Missed mate',
    'Taking your chances',
    'target',
    'missed',
    'When their king is short of squares, try every check first.',
  ),
  'no-recapture': pattern('Did not take back', 'Taking your chances', 'target', 'missed', 'When something is taken, look at the recapture first.'),
  'missed-free-piece': pattern(
    'Missed a free piece',
    'Taking your chances',
    'target',
    'missed',
    'Start every turn by looking for pieces nobody defends.',
  ),
  'missed-fork': pattern('Missed a fork', 'Taking your chances', 'fork', 'missed', 'Spot their loose pieces, then look for a move that hits two.'),
  'missed-tactic': pattern('Missed a tactic', 'Taking your chances', 'target', 'missed', 'Look at checks, captures and threats before quiet moves.'),
  'king-in-middle': pattern('King left in the middle', 'King safety', 'tower', 'quiet', 'If you can castle and nothing is hanging, castle.'),
  'king-cover': pattern('Opened the king’s cover', 'King safety', 'tower', 'quiet', 'Leave the pawns in front of your king where they are.'),
  'behind-in-development': pattern(
    'Fell behind in development',
    'Opening play',
    'rise',
    'quiet',
    'In the opening, bring out a new piece with each move.',
  ),
  'lost-ground': pattern('Lost ground in the opening', 'Opening play', 'rise', 'quiet', IMPROVE),
  'traded-soon': pattern('Traded too soon', 'Planning', 'compass', 'quiet', 'Before you capture, ask who gains from the trade.'),
  drift: pattern('Let the position drift', 'Planning', 'compass', 'quiet', IMPROVE),
  'endgame-slip': pattern('Slipped in the endgame', 'Endgames', 'king', 'quiet', 'In endgames, bring the king out and push passed pawns.'),
};

export const habitFor = (id: PatternId, piece = 'pieces') => PATTERNS[id].habit.replace('{piece}', piece);
