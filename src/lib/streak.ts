import { platform } from '../platform.ts';

export interface Streak {
  count: number;
  best: number;
  /** Pacific Time day (YYYY-MM-DD) of the last finished game. */
  lastDay: string | null;
}

export interface StreakStatus {
  count: number;
  best: number;
  /** `pending`: alive, but today still needs a game. `secured`: today is done. */
  state: 'none' | 'pending' | 'secured';
}

export const NO_STREAK: Streak = { count: 0, best: 0, lastDay: null };

const PACIFIC = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function pacificDay(now: number): string {
  const parts = Object.fromEntries(PACIFIC.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** The calendar day a game counts for: Pacific Time on the website, the device's own day in the app. */
export function streakDay(now: number): string {
  if (!platform.localDays) return pacificDay(now);
  const date = new Date(now);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** The calendar day before. Works on the date alone, so DST changes cannot shift it. */
function previousDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

export function streakStatus({ count, best, lastDay }: Streak, now: number): StreakStatus {
  const today = streakDay(now);
  if (count > 0 && lastDay === today) return { count, best, state: 'secured' };
  if (count > 0 && lastDay === previousDay(today)) return { count, best, state: 'pending' };
  return { count: 0, best, state: 'none' };
}

/** Record a finished game. */
export function extendStreak(streak: Streak, now: number): Streak {
  const status = streakStatus(streak, now);
  if (status.state === 'secured') return streak;
  const count = status.count + 1;
  return { count, best: Math.max(streak.best, count), lastDay: streakDay(now) };
}
