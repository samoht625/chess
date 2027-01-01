import { useEffect, useRef } from 'react';

const LOW_MS = 30_000;

export function formatClock(ms: number): string {
  const clamped = Math.max(0, ms);
  if (clamped < 20_000) {
    const tenths = Math.ceil(clamped / 100);
    return `0:${String(Math.floor(tenths / 10)).padStart(2, '0')}.${tenths % 10}`;
  }
  const seconds = Math.ceil(clamped / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

interface Props {
  /** Time left when the current turn began. */
  base: number;
  /** When the running turn began, or null while this clock is stopped. */
  since: number | null;
  /** The moment the clock was paused at, or null while it runs. */
  pausedAt?: number | null;
  label: string;
}

/** Writes to the DOM directly so a ticking clock never re-renders the page. */
export function Clock({ base, since, pausedAt = null, label }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const paint = () => {
      const left = since === null ? base : base - ((pausedAt ?? Date.now()) - since);
      const element = ref.current;
      if (!element) return;
      const text = formatClock(left);
      if (element.textContent !== text) element.textContent = text;
      element.classList.toggle('low', left < LOW_MS);
    };
    paint();
    if (since === null || pausedAt !== null) return;
    const timer = setInterval(paint, 100);
    return () => clearInterval(timer);
  }, [base, since, pausedAt]);
  return (
    <div ref={ref} className={`clock${since === null ? '' : ' running'}`} role="timer" aria-label={label}>
      {formatClock(base)}
    </div>
  );
}
