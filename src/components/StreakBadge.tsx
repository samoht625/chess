import { useEffect, useState } from 'react';
import { type Streak, streakStatus } from '../lib/streak.ts';
import { platform } from '../platform.ts';
import { Icon } from './Icon.tsx';

/** The current time, refreshed so the badge is right after Pacific midnight. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return now;
}

interface Props {
  streak: Streak;
  compact?: boolean;
  /** The game that just ended added a day. */
  extended?: boolean;
}

export function StreakBadge({ streak, compact = false, extended = false }: Props) {
  const { count, best, state } = streakStatus(streak, useNow());
  if (compact && state === 'none') return null;
  const hint = { none: 'Finish a game today to start one', pending: 'Play today to keep it', secured: 'Done for today' }[state];
  return (
    <div className={`streak ${state}${compact ? ' compact' : ''}${extended ? ' extended' : ''}`} data-testid="streak" title={platform.localDays ? undefined : 'Days run on Pacific Time'}>
      <Icon name="flame" />
      <strong>{count ? `${count}-day streak` : 'No streak'}</strong>
      {!compact && <span>{hint}</span>}
      {!compact && best > count && <span className="best-streak">Best {best}</span>}
    </div>
  );
}
