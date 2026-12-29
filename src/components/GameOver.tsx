import { type Ref, useEffect, useRef, useState } from 'react';
import { endingText, resultEmblem, reviewLabel } from '../lib/ending.ts';
import { signed } from '../lib/rating.ts';
import type { Streak } from '../lib/streak.ts';
import type { GameRecord } from '../lib/types.ts';
import type { Analysis } from '../useAnalysis.ts';
import { REDUCED_MOTION } from '../useMedia.ts';
import { EmblemIcon } from './EmblemIcon.tsx';
import { Icon } from './Icon.tsx';
import { StreakBadge } from './StreakBadge.tsx';

const COUNT_DELAY_MS = 420;
const COUNT_MS = 800;

/** Counts from one number to the other once, after the card has arrived. */
function useCount(from: number, to: number): number {
  const [value, setValue] = useState(from);
  useEffect(() => {
    if (window.matchMedia(REDUCED_MOTION).matches) {
      setValue(to);
      return;
    }
    const start = performance.now() + COUNT_DELAY_MS;
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / COUNT_MS));
      setValue(Math.round(from + (to - from) * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [from, to]);
  return value;
}

interface Props {
  ref: Ref<HTMLElement>;
  record: GameRecord;
  streak: Streak;
  streakExtended: boolean;
  analysis: Analysis | null;
  /** The player is looking at the board; the card keeps its state out of sight. */
  away: boolean;
  dismissLabel: string;
  onDismiss: () => void;
  onReview: () => void;
  onRematch: () => void;
  onNewGame: () => void;
}

export function GameOver({
  ref,
  record,
  streak,
  streakExtended,
  analysis,
  away,
  dismissLabel,
  onDismiss,
  onReview,
  onRematch,
  onNewGame,
}: Props) {
  const { outcome, ratingBefore, ratingAfter, review } = record;
  const { title, detail } = endingText(record);
  const rating = useCount(ratingBefore, ratingAfter);
  const heading = useRef<HTMLHeadingElement>(null);
  const failed = analysis?.failed ?? false;
  const pending = !review && !failed;
  const progress = analysis?.progress ?? 0;

  // Screen readers announce the result, and Tab continues into the card.
  useEffect(() => {
    if (!away) heading.current?.focus({ preventScroll: true });
  }, [away]);

  return (
    <section ref={ref} className={`game-over ${outcome}${away ? ' away' : ''}`} inert={away} aria-labelledby="game-over-title">
      <div className="over-head">
        <span className="over-emblem">
          <EmblemIcon emblem={resultEmblem(record)} />
        </span>
        <div className="over-text">
          <h2 ref={heading} id="game-over-title" tabIndex={-1}>
            {title}
          </h2>
          <p>{detail}</p>
        </div>
        <button type="button" className="dismiss" onClick={onDismiss}>
          {dismissLabel}
        </button>
      </div>

      <div className="over-stats">
        <div className="over-rating" role="img" aria-label={`Rating ${ratingBefore} to ${ratingAfter}`}>
          <span>{ratingBefore}</span>
          <span>→</span>
          <strong>{rating}</strong>
          <em>{signed(ratingAfter - ratingBefore)}</em>
        </div>
        <StreakBadge streak={streak} compact extended={streakExtended} />
      </div>

      <div className="over-actions">
        <button type="button" className={`primary review-button${pending ? ' pending' : ''}`} onClick={onReview}>
          {pending && <span className="review-progress" style={{ transform: `scaleX(${progress})` }} />}
          <span className="review-label">{reviewLabel(review, failed)}</span>
          {pending ? (
            <span className="review-status">Analyzing… {Math.round(progress * 100)}%</span>
          ) : (
            <Icon name="arrow" />
          )}
        </button>
        <button type="button" className="secondary" onClick={onRematch}>
          Rematch
        </button>
        <button type="button" className="secondary" onClick={onNewGame}>
          New game
        </button>
      </div>
    </section>
  );
}
