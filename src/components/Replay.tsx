import { type ReactNode, useEffect, useRef } from 'react';
import type { Mode, WalkStep } from '../review/walkthrough.ts';
import { Icon } from './Icon.tsx';

interface TimelineProps {
  mode: Mode;
  steps: WalkStep[];
  /** The other mode's line. It reserves its space, so switching never moves the controls. */
  alternative: WalkStep[];
  /** Zero is the position before the mistake. */
  current: number;
  onSelect: (step: number) => void;
}

export function Timeline({ mode, steps, alternative, current, onSelect }: TimelineProps) {
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = ref.current;
    const active = list?.children[current] as HTMLElement | undefined;
    // scrollIntoView would also scroll the page, so move only the strip.
    if (list && active) {
      list.scrollTo({ left: active.offsetLeft - (list.clientWidth - active.offsetWidth) / 2, behavior: 'smooth' });
    }
  }, [current, steps]);

  return (
    <div className={`timeline ${mode}`}>
      <ol ref={ref} aria-label={mode === 'why' ? 'Why it fails, step by step' : 'Better move, step by step'}>
        {['Before', ...steps.map((step) => step.label)].map((label, index) => (
          <li key={index} className={index < current ? 'done' : undefined}>
            <button type="button" aria-current={index === current ? 'step' : undefined} onClick={() => onSelect(index)}>
              {label}
            </button>
          </li>
        ))}
      </ol>
      <ol className="off" aria-hidden="true">
        {['Before', ...alternative.map((step) => step.label)].map((label, index) => (
          <li key={index}>
            <span>{label}</span>
          </li>
        ))}
      </ol>
      <p className="status" role="status">
        {steps[current - 1]?.status ?? 'Before your move'}
      </p>
    </div>
  );
}

interface ControlsProps {
  current: number;
  last: number;
  playing: boolean;
  onStep: (step: number) => void;
  onPlay: () => void;
  children?: ReactNode;
}

export function Controls({ current, last, playing, onStep, onPlay, children }: ControlsProps) {
  return (
    <div className="controls">
      <div className="transport" role="group" aria-label="Step through this line">
        <button type="button" disabled={current === 0} onClick={() => onStep(current - 1)}>
          <Icon name="prev" />
          Prev
        </button>
        <button type="button" className="play" onClick={onPlay}>
          <Icon name={playing ? 'pause' : 'play'} />
          {playing ? 'Pause' : current >= last ? 'Replay' : 'Play'}
        </button>
        <button type="button" disabled={current >= last} onClick={() => onStep(current + 1)}>
          Next
          <Icon name="next" />
        </button>
      </div>
      {children}
    </div>
  );
}
