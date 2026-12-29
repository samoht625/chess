import { useMemo } from 'react';
import type { Review } from '../lib/types.ts';
import { winPercent } from '../review/analyze.ts';
import { moveNumber } from '../review/walkthrough.ts';
import { tagClass } from './MoveList.tsx';

interface Props {
  review: Review;
  /** Number of moves played in the position on the board. */
  current: number;
  selected: number | null;
  onSelect: (count: number) => void;
  onMistake: (index: number) => void;
}

export function EvalGraph({ review, current, selected, onSelect, onMistake }: Props) {
  const last = review.scores.length - 1;
  const points = useMemo(
    () => review.scores.map((score, i) => [(i / last) * 100, 100 - winPercent(score)] as const),
    [review, last],
  );
  const path = points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(1)}`).join(' ');
  return (
    <div className="area-graph graph">
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        role="img"
        aria-label="Your winning chances over the game"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          onSelect(Math.round(((event.clientX - rect.left) / rect.width) * last));
        }}
      >
        <polygon points={`0,100 ${path} 100,100`} />
        <line className="middle" x1="0" x2="100" y1="50" y2="50" />
        <polyline points={path} />
        <line className="cursor" x1={(current / last) * 100} x2={(current / last) * 100} y1="0" y2="100" />
      </svg>
      {review.moments.map((moment, index) => {
        const [x, y] = points[moment.ply + 1];
        return (
          <button
            key={moment.ply}
            type="button"
            className={`graph-dot ${tagClass(moment.tag)}`}
            style={{ left: `${x}%`, top: `clamp(10px, ${y}%, 100% - 10px)` }}
            aria-label={`Mistake ${index + 1}, move ${moveNumber(moment.ply)}`}
            aria-current={selected === index ? 'true' : undefined}
            onClick={() => onMistake(index)}
          >
            {index + 1}
          </button>
        );
      })}
    </div>
  );
}
