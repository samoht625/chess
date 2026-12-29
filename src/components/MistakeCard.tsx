import type { ReactNode } from 'react';
import type { Moment } from '../lib/types.ts';
import { formatScore } from '../review/explain.ts';
import { type Mode, moveNumber } from '../review/walkthrough.ts';
import { tagClass } from './MoveList.tsx';

interface Props {
  moment: Moment;
  index: number;
  total: number;
  playedSan: string;
  mode: Mode;
  onMode: (mode: Mode) => void;
  /** The replay controls. */
  children: ReactNode;
}

export function MistakeCard({ moment, index, total, playedSan, mode, onMode, children }: Props) {
  const modes = [
    { mode: 'why', label: 'You played', san: playedSan, action: 'See why it fails' },
    { mode: 'better', label: 'Better', san: moment.bestSan, action: 'See better move' },
  ] as const;
  return (
    <article className={`area-feedback mistake ${tagClass(moment.tag)}`} data-testid="mistake">
      <header className="mistake-head">
        <p className="mistake-meta">
          <span className="mistake-count">
            Mistake {index + 1} of {total} · Move {moveNumber(moment.ply)}
          </span>
          <span className="severity">{moment.tag}</span>
          <span className="shift" aria-label={`Evaluation ${formatScore(moment.before)} to ${formatScore(moment.after)}`}>
            {formatScore(moment.before)} <span aria-hidden="true">→</span> <b>{formatScore(moment.after)}</b>
          </span>
        </p>
        <h2>{moment.title}</h2>
      </header>

      <div className="modes" role="group" aria-label="Line to replay">
        {modes.map((item) => (
          <button
            key={item.mode}
            type="button"
            className={item.mode}
            aria-pressed={mode === item.mode}
            onClick={() => onMode(item.mode)}
          >
            <span>
              {item.label} <b>{item.san}</b>
            </span>
            <span className="action">{item.action}</span>
          </button>
        ))}
      </div>

      <div className="explain">
        {/* Both texts share one cell, so switching never moves the controls below. */}
        <div className="explain-text">
          <p className={mode === 'why' ? undefined : 'off'} aria-hidden={mode !== 'why'}>
            {moment.problem}
          </p>
          <p className={mode === 'better' ? undefined : 'off'} aria-hidden={mode !== 'better'}>
            {moment.solution}
          </p>
        </div>
        <p className="lesson">{moment.lesson}</p>
      </div>

      {children}
    </article>
  );
}
