import type { Answer, GameRecord, LessonResult, Moment, MoveRecord, PatternId, Review } from '../lib/types.ts';
import { REVIEW_VERSION } from '../lib/types.ts';
import { HISTORY_GAMES, RUSHED_CLOCK_MS, RUSHED_MS, TIME_TROUBLE_MS } from './config.ts';
import { PATTERNS } from './patterns.ts';
import { lossBetween } from './score.ts';

const seconds = (ms: number) => {
  const n = Math.max(1, Math.round(ms / 1000));
  return `${n} second${n === 1 ? '' : 's'}`;
};

export const isRushed = ({ spent, clock }: Pick<MoveRecord, 'spent' | 'clock'>) => spent < RUSHED_MS && clock >= RUSHED_CLOCK_MS;
export const inTimeTrouble = ({ clock }: Pick<MoveRecord, 'clock'>) => clock < TIME_TROUBLE_MS;

export interface Seen {
  count: number;
  of: number;
}

/**
 * In how many of the last ten reviewed games up to this one the pattern came up, this game included.
 * `games` is newest first, as stored.
 */
export function timesSeen(games: GameRecord[], current: GameRecord, pattern: PatternId): Seen {
  const reviewed = games
    .filter((game) => game.id === current.id || (game.review?.version === REVIEW_VERSION && game.date <= current.date))
    .map((game) => (game.id === current.id ? current : game));
  if (!reviewed.some((game) => game.id === current.id)) reviewed.unshift(current);
  const window = reviewed.slice(0, HISTORY_GAMES);
  return { count: window.filter((game) => game.review?.moments.some((m) => m.pattern === pattern)).length, of: window.length };
}

export const seenBefore = ({ count }: Seen) => count >= 2;
const ofLast = ({ count, of }: Seen) => `${count} of your last ${of} games`;

export interface Fact {
  kind: 'rushed' | 'trouble' | 'seen' | 'also';
  text: string;
}

export function factsFor(record: Pick<MoveRecord, 'spent' | 'clock'>, pattern: PatternId, seen: Seen, also: string[]): Fact[] {
  const facts: Fact[] = [];
  if (isRushed(record)) facts.push({ kind: 'rushed', text: `Played in ${seconds(record.spent)}` });
  if (inTimeTrouble(record)) facts.push({ kind: 'trouble', text: `You had ${seconds(record.clock)} left` });
  if (seenBefore(seen)) facts.push({ kind: 'seen', text: `${PATTERNS[pattern].counted}: ${ofLast(seen)}` });
  if (also.length) facts.push({ kind: 'also', text: `Also good: ${also.slice(0, 2).join(', ')}` });
  return facts;
}

export const ANSWER_WORDS: Record<Answer, string> = { clean: 'Found it', helped: 'With a hint', shown: 'Shown' };

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five'];

export function recapSummary(total: number, results: (LessonResult | null | undefined)[]): string {
  if (total === 0) return 'Nothing to criticise. Every move you made matched the engine’s first choice.';
  const found = results.slice(0, total).filter((r) => r && r.better !== 'shown').length;
  if (found === 0) return `${NUMBERS[total] ?? total} to remember.`;
  if (total === 1) return 'You found the better move yourself.';
  return `You found ${found} of the ${total} better moves yourself.`;
}

export interface Focus {
  pattern: PatternId;
  habit: string;
  reason: string;
  /** Index of the lesson it comes from. */
  index: number;
}

const cost = (moment: Moment) => lossBetween(moment.before, moment.after);

/** The one habit to take along: the commonest pattern, and on a tie the costliest. */
export function pickFocus(moments: Moment[], seen: (pattern: PatternId) => Seen, when = 'today'): Focus | null {
  if (!moments.length) return null;
  const groups = new Map<PatternId, { count: number; index: number; cost: number }>();
  moments.forEach((moment, index) => {
    const group = groups.get(moment.pattern);
    const c = cost(moment);
    if (!group) groups.set(moment.pattern, { count: 1, index, cost: c });
    else {
      group.count++;
      if (c > group.cost) Object.assign(group, { index, cost: c });
    }
  });
  const [pattern, top] = [...groups].sort(([, a], [, b]) => b.count - a.count || b.cost - a.cost)[0];
  const { name } = PATTERNS[pattern];
  const history = seen(pattern);
  const times = top.count === 2 ? 'twice' : top.count === 3 ? 'three times' : `${top.count} times`;
  const again = seenBefore(history) ? ` and in ${ofLast(history)}` : '';
  const reason =
    top.count > 1
      ? `${name} came up ${times} ${when}${again}.`
      : moments.length === 1
        ? `${name} came up ${when}${again}.`
        : `${name} was your costliest mistake ${when}${again ? `, and came up in ${ofLast(history)}` : ''}.`;
  return { pattern, habit: moments[top.index].lesson, reason, index: top.index };
}

/** Records a lesson's result. The first result is kept. */
export function withResult(game: GameRecord, index: number, result: LessonResult): GameRecord {
  if (game.lessons?.[index]) return game;
  const lessons = Array.from({ length: game.review?.moments.length ?? index + 1 }, (_, i) => game.lessons?.[i] ?? null);
  lessons[index] = result;
  return { ...game, lessons };
}

export const allFinished = (review: Review, lessons: GameRecord['lessons'], skip: (index: number) => boolean = () => false) =>
  review.moments.every((_, i) => Boolean(lessons?.[i]) || skip(i));

export const withReviewed = (game: GameRecord, at: number): GameRecord => (game.reviewed ? game : { ...game, reviewed: at });
