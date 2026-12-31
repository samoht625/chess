import { moveLabel, PIECE_NAME, type Step, turnOf } from '../lib/chess.ts';
import type { Color, Tag } from '../lib/types.ts';
import { CAPTION_MAX } from './config.ts';
import { type Diagnosis, isCastle, recaptures } from './explain.ts';
import { TAG_MARK } from './score.ts';
import { board, isCheck, isMate, list, named, sideName, targetWords, type Threat, threatsAfter, threatWords } from './threats.ts';

export const moveNumber = (ply: number) => Math.floor(ply / 2) + 1;

export type CaptionTone = 'bad' | 'weak' | 'slight' | 'fine' | 'top';

export interface Caption {
  /** The move it is about, in bold: "7… Qd4". */
  lead: string;
  mark?: string;
  tone?: CaptionTone;
  /** What follows. `**` marks bold. */
  text: string;
}

export const plain = (text: string) => text.replaceAll('**', '');

export const captionText = ({ lead, mark = '', text }: Caption) => `${lead}${mark} ${plain(text)}`.trim();

/** The first of several wordings that fits in a caption. */
export function caption(lead: string, options: string | string[], mark?: string, tone?: CaptionTone): Caption {
  const choices = typeof options === 'string' ? [options] : options;
  const room = CAPTION_MAX - lead.length - (mark?.length ?? 0) - 1;
  let text = choices.find((choice) => plain(choice).length <= room);
  if (text === undefined) {
    // Drop whole sentences from the end before cutting anything.
    text = plain(choices[choices.length - 1]);
    const cut = text.slice(0, room);
    const stop = cut.lastIndexOf('. ');
    text = stop > 20 ? cut.slice(0, stop + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
  }
  return { lead, text, ...(mark ? { mark, tone } : {}) };
}

export const TAG_TONE: Record<Tag, CaptionTone> = { Blunder: 'bad', Mistake: 'weak', 'Missed Win': 'weak', Inaccuracy: 'slight' };

export const numbered = (ply: number, san: string) => `${moveLabel(ply)} ${san}`;

export const checking = (lead: string) => caption(lead, 'Checking your move…');

export const anchorCaption = (ply: number, fen: string) =>
  caption(`Move ${moveNumber(ply)}`, `${sideName(fen)} to move. The faded arrow is the move you played.`);

/** His move, while question 1 is open. */
export function questionCaption(lead: string, played: Step, tag: Tag, opponent: string): Caption {
  const { captured, to } = played.move;
  const did = captured ? `You took the ${named(captured, to)}.` : `You played ${played.san}.`;
  return caption(lead, `${did} ${opponent} has one reply that punishes it.`, TAG_MARK[tag], TAG_TONE[tag]);
}

/** "Down a knight for a pawn" becomes "You are down a knight for a pawn." */
export function outcomeSentence(outcome: string): string {
  if (outcome.startsWith('Down ')) return `You are d${outcome.slice(1)}.`;
  if (outcome.startsWith('Mated in')) return `You are m${outcome.slice(1)}.`;
  if (outcome === 'Checkmate') return '';
  if (outcome === 'Even') return 'The game is level now.';
  return `${outcome}.`;
}

/** A plain account of one move. */
export function narrate(step: Step, user: Color, opponent: string, threats: Threat[] = [], retake = false, evading = false): string {
  const { move, san } = step;
  const mine = move.color === user;
  const who = mine ? 'You' : opponent;
  const verb = (base: string) => (mine ? base : `${base}s`);
  if (isMate(san)) return 'Checkmate.';
  const threat = threats[0];
  const and = threat ? (threat.type ? ` and ${verb('attack')} ${threatWords(threat)}` : ` and ${verb('threaten')} ${threatWords(threat)}`) : '';
  if (move.captured) {
    const what = retake ? `${verb('take')} back on ${move.to}` : `${verb('take')} the ${PIECE_NAME[move.captured]}`;
    return `${who} ${what}${isCheck(san) ? ' with check' : ''}${and}.`;
  }
  if (isCastle(move)) return `${who} ${verb('castle')}${and}.`;
  if (isCheck(san)) return threat ? `Check. ${who} also ${verb('attack')} ${threatWords(threat)}.` : 'Check.';
  if (move.promotion) return `${who} ${verb('promote')} to a ${PIECE_NAME[move.promotion]}${and}.`;
  if (threats.length > 1) return `${who} ${verb('threaten')} ${list(threats.map(threatWords))}.`;
  if (threat) return threat.type ? `${who} ${verb('attack')} ${threatWords(threat)}.` : `${who} ${verb('threaten')} ${threatWords(threat)}.`;
  if (evading) return `${who} ${verb('get')} out of check.`;
  return `${who} ${verb('continue')}.`;
}

/** Whether nothing takes back after the capture at `index`. */
function freeCapture(steps: Step[], index: number): boolean {
  const { move, fen } = steps[index];
  const later = steps.slice(index + 1).some((s) => s.move.captured && s.move.to === move.to);
  return !later && !recaptures(steps, index + 1) && board(fen).attackers(move.to, turnOf(fen)).length === 0;
}

/** What the punishing reply does. */
function replyWords(d: Diagnosis, steps: Step[], opponent: string): string[] {
  const reply = steps[1];
  const { move, san } = reply;
  const threats = threatsAfter(reply, steps.slice(2));
  if (isMate(san)) return ['Checkmate.'];
  if (d.pattern === 'fork' && d.targets.length > 1) {
    const words = targetWords(d.targets);
    return [`One move, two threats: ${words}. You can only stop one.`, `One move, two threats: ${words}.`];
  }
  if (move.captured) {
    const free = d.loss >= 1 && freeCapture(steps, 1) ? ', and nothing takes back' : '';
    const threat = threats[0];
    const base = recaptures(steps, 1) ? `${opponent} takes back on ${move.to}` : `${opponent} takes the ${PIECE_NAME[move.captured]}`;
    if (!threat || free) return [`${base}${free}.`];
    const also =
      threat.from === move.to
        ? ` and ${threat.type ? 'attacks' : 'threatens'} ${threatWords(threat)}`
        : threat.type
          ? `, and ${threatWords(threat)} is under threat`
          : `, and mate on ${threat.to} looms`;
    return [`${base}${also}.`, `${base}.`];
  }
  if (d.pattern === 'walked-into-mate') {
    const count = Math.abs(d.after.mate ?? 0);
    return [`${opponent} starts a forced mate in ${count}.`];
  }
  if (threats.length) return [narrate(reply, d.color, opponent, threats)];
  if (d.pattern === 'piece-chased' && d.targets.length) return [`${opponent} attacks ${targetWords(d.targets)} and gains time.`];
  if (isCheck(san)) return [`${opponent} gives check.`];
  const later = steps.slice(2).find(({ move: m }) => m.captured && m.color !== d.color);
  if (later && d.loss >= 1) return [`${opponent} sets up ${later.san}, which takes the ${PIECE_NAME[later.move.captured!]}.`];
  return [`${opponent}’s best answer.`];
}

/** A defence in the punishing line that does not save him. */
function defenceWords(d: Diagnosis, steps: Step[], index: number): string | null {
  const step = steps[index];
  const before = threatsAfter(steps[index - 1], steps.slice(index));
  const ahead = steps.slice(index + 1);
  const at = ahead.findIndex(({ move }, i) => move.color !== d.color && move.captured && !recaptures(steps, index + 2 + i));
  const next = ahead[at];
  if (!next || d.loss < 1) return null;
  const falls = `the ${PIECE_NAME[next.move.captured!]}`;
  if (recaptures(steps, index)) return `You take back, but ${falls} still falls.`;
  if (step.move.captured) return null;
  const stopped = before.find((threat) => threat.to !== next.move.to && threat.to !== step.move.from);
  if (stopped && (d.pattern === 'fork' || !stopped.type)) {
    return `You stop ${stopped.type ? threatWords(stopped) : 'the mate'}, but ${falls} still falls.`;
  }
  if (before.some((threat) => threat.to === step.move.from) && next.move.to === step.move.to) {
    return `The ${PIECE_NAME[step.move.piece]} runs, but it still falls.`;
  }
  if (isCheck(steps[index - 1].san)) return `You get out of check, but ${falls} still falls.`;
  if (before.some((threat) => threat.to === next.move.to)) return `This does not save ${falls}.`;
  return `You try ${step.san}, but ${next.san} follows.`;
}

/** The caption for step `index` of the punishing line, where step 0 is his move. */
export function playedCaption(d: Diagnosis, steps: Step[], index: number, ply: number, tag: Tag, outcome: string, opponent: string): Caption {
  const step = steps[index];
  const lead = numbered(ply + index, step.san);
  const last = index === steps.length - 1;
  const tail = last && !isMate(step.san) ? outcomeSentence(outcome) : '';
  const finish = (options: string[], mark?: string, tone?: CaptionTone) =>
    caption(lead, tail ? [...options.map((o) => `${o} ${tail}`), ...options] : options, mark, tone);

  if (index === 0) {
    const { captured, to } = step.move;
    const did = captured ? `You take the ${named(captured, to)}.` : isCheck(step.san) ? 'You give check.' : 'The move you played.';
    return finish([did], TAG_MARK[tag], TAG_TONE[tag]);
  }
  if (index === 1) {
    const strong = d.kind === 'punished' && !isMate(step.san);
    return finish(replyWords(d, steps, opponent), strong ? '!' : undefined, 'fine');
  }
  const mine = step.move.color === d.color;
  if (mine && !isMate(step.san)) {
    const defence = defenceWords(d, steps, index);
    if (defence) return finish([defence]);
  }
  const threats = mine ? [] : threatsAfter(step, steps.slice(index + 1));
  const retake = recaptures(steps, index);
  const evading = isCheck(steps[index - 1].san);
  return finish([narrate(step, d.color, opponent, threats, retake, evading), narrate(step, d.color, opponent, [], retake, evading)]);
}

/** The caption for step `index` of the better line. `first` is what the better move does. */
export function betterCaption(steps: Step[], index: number, ply: number, user: Color, opponent: string, first: string, extra = ''): Caption {
  const step = steps[index];
  const lead = numbered(ply + index, step.san);
  if (index === 0) return caption(lead, extra ? [`${first} ${extra}`, first] : first);
  const threats = step.move.color === user ? threatsAfter(step, steps.slice(index + 1)) : [];
  const retake = recaptures(steps, index);
  const evading = isCheck(steps[index - 1].san);
  return caption(lead, [narrate(step, user, opponent, threats, retake, evading), narrate(step, user, opponent, [], retake, evading)]);
}

export interface GameMove {
  step: Step;
  ply: number;
  user: Color;
  opponent: string;
  tag?: Tag | null;
  /** Index of the lesson on this move. */
  lesson?: number;
  preferred?: string;
  threats?: Threat[];
}

/** The caption for a move of the game. */
export function gameCaption({ step, ply, user, opponent, tag, lesson, preferred, threats = [] }: GameMove): Caption {
  const lead = numbered(ply, step.san);
  const { move, san } = step;
  if (move.color === user) {
    const mark = tag ? TAG_MARK[tag] : undefined;
    const tone = tag ? TAG_TONE[tag] : undefined;
    if (lesson !== undefined) return caption(lead, `Mistake ${lesson + 1}. Open the lesson to work through it.`, mark, tone);
    if (tag) {
      const how = tag === 'Inaccuracy' ? 'gives up a little.' : 'loses ground.';
      return caption(lead, preferred ? `${how} The engine preferred ${preferred}.` : how, mark, tone);
    }
    if (isMate(san)) return caption(lead, 'Checkmate.');
    if (move.captured || isCheck(san) || isCastle(move)) return caption(lead, narrate(step, user, opponent));
    return caption(lead, '');
  }
  if (isMate(san)) return caption(lead, `${opponent} delivers checkmate.`);
  const did = move.captured
    ? `takes the ${PIECE_NAME[move.captured]}`
    : isCheck(san)
      ? 'gives check'
      : isCastle(move)
        ? 'castles'
        : `plays ${san}`;
  const threat = threats[0];
  const base = `${opponent} ${did}`;
  if (!threat) return caption(lead, `${base}.`);
  return caption(lead, [`${base} and ${threat.type ? 'attacks' : 'threatens'} ${threatWords(threat)}.`, `${base}.`]);
}
