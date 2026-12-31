import { Fragment, memo, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import type { Color, Score } from '../lib/types.ts';
import { LINE_NAME } from '../review/lines.ts';
import { formatScore, type GameEnd, standing, winPercent } from '../review/score.ts';
import type { Trail as TrailData } from '../review/view.ts';
import type { Caption as CaptionData } from '../review/walkthrough.ts';
import { Icon, type IconName } from './Icon.tsx';

/** Text in which `**` marks bold. */
export function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split('**').map((part, i) => (i % 2 ? <b key={i}>{part}</b> : <Fragment key={i}>{part}</Fragment>))}
    </>
  );
}

interface AdvantageProps {
  score: Score | null;
  end: GameEnd | null;
  thinking: boolean;
  user: Color;
  opponent: string;
}

export function Advantage({ score, end, thinking, user, opponent }: AdvantageProps) {
  // The bar keeps its last width while the engine thinks.
  const last = useRef(50);
  if (score) last.current = winPercent(score);
  const share = last.current;
  const hidden = !score && !thinking && !end;
  const words = thinking ? 'Thinking…' : score || end ? standing(score ?? { cp: 0, mate: null }, opponent, end) : '';
  return (
    <div className="advantage" data-testid="advantage">
      <div
        className={`bar${user === 'b' ? ' black' : ''}${thinking ? ' thinking' : ''}${hidden ? ' hidden' : ''}`}
        role="img"
        aria-label={hidden ? 'Winning chances not known yet' : `Your winning chances: ${Math.round(share)} in 100`}
      >
        <span style={{ width: `${share.toFixed(1)}%` }} />
      </div>
      <span className="standing">
        {words}
        {score && !thinking && !end && <b>{formatScore(score)}</b>}
      </span>
    </div>
  );
}

export function Caption({ caption }: { caption: CaptionData }) {
  return (
    <p className="caption" role="status" aria-live="polite" aria-atomic="true" data-swipe>
      <b>
        {caption.lead}
        {caption.mark && <span className={caption.tone}>{caption.mark}</span>}
      </b>
      {caption.text && ' '}
      <Rich text={caption.text} />
    </p>
  );
}

export const Trail = memo(function Trail({ trail, onSeek }: { trail: TrailData; onSeek: (at: number) => void }) {
  const ref = useRef<HTMLOListElement>(null);
  const [edges, setEdges] = useState({ before: false, after: false });
  const { kind, anchor, chips, at, active } = trail;
  // Chips widen when their verdict arrives.
  const content = chips.map((chip) => chip.text + (chip.mark ?? '')).join();

  const measure = () => {
    const list = ref.current;
    if (!list) return;
    const before = list.scrollLeft > 1;
    const after = list.scrollLeft + list.clientWidth < list.scrollWidth - 1;
    setEdges((old) => (old.before === before && old.after === after ? old : { before, after }));
  };

  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const reveal = () => {
      const now = list.children[at - 1] as HTMLElement | undefined;
      if (!now) list.scrollLeft = 0;
      else {
        // scrollIntoView would also scroll the page, so move only the strip.
        const frame = list.getBoundingClientRect();
        const chip = now.getBoundingClientRect();
        const room = frame.width;
        const start = Math.floor(chip.left - frame.left + list.scrollLeft);
        const end = Math.ceil(chip.right - frame.left + list.scrollLeft);
        const ahead = now.nextElementSibling ? 28 : 0;
        const behind = now.previousElementSibling ? 20 : 0;
        if (end + ahead > list.scrollLeft + room) list.scrollLeft = end + ahead - room;
        else if (start - behind < list.scrollLeft) list.scrollLeft = Math.max(0, start - behind);
      }
      measure();
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    // The web font can arrive late and widen every chip.
    const now = list.children[at - 1];
    if (now) observer.observe(now);
    return () => observer.disconnect();
  }, [at, content, kind, anchor]);

  return (
    <div className={`trail line-${kind}`} data-line={kind}>
      <span className="label">{LINE_NAME[kind]}</span>
      <button
        type="button"
        className="anchor"
        aria-current={at === 0 ? 'step' : undefined}
        aria-label={`Back to ${anchor === 'Start' ? 'the start' : anchor.toLowerCase()}`}
        disabled={!active}
        onClick={() => onSeek(0)}
      >
        <Icon name="reset" />
        {anchor}
      </button>
      <ol
        ref={ref}
        className={`chips${at > 0 ? ' after-done' : ''}${edges.before ? ' more-before' : ''}${edges.after ? ' more-after' : ''}`}
        aria-label="The moves on the board"
        onScroll={measure}
      >
        {chips.map((chip, i) => (
          <li key={i} className={i < at - 1 ? 'done' : undefined}>
            <button
              type="button"
              aria-current={i === at - 1 ? 'step' : undefined}
              disabled={!active || chip.unknown}
              onClick={() => onSeek(i + 1)}
            >
              {chip.text}
              {chip.mark && <sup className={chip.tone}>{chip.mark}</sup>}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
});

/* ---------- Controls ---------- */

export function Controls({ children }: { children: ReactNode }) {
  return (
    <div className="controls" role="group" aria-label="Controls">
      {children}
    </div>
  );
}

interface StepProps {
  icon: IconName;
  label: string;
  disabled?: boolean;
  onPress: () => void;
}

export function StepButton({ icon, label, disabled, onPress }: StepProps) {
  return (
    <button type="button" className="square-btn" aria-label={label} title={label} disabled={disabled} onClick={onPress}>
      <Icon name={icon} />
    </button>
  );
}

interface WideProps {
  children: ReactNode;
  look?: 'primary' | 'cream' | 'quiet';
  icon?: IconName;
  after?: IconName;
  /** The move this button plays. */
  move?: string;
  /** Pressed by Space and Enter. */
  main?: boolean;
  disabled?: boolean;
  onPress: () => void;
}

export function Wide({ children, look, icon, after, move, main, disabled, onPress }: WideProps) {
  return (
    <button
      type="button"
      className={`wide${look ? ` ${look}` : ''}`}
      data-main={main ? '' : undefined}
      disabled={disabled}
      onClick={onPress}
    >
      {icon && <Icon name={icon} />}
      <span>{children}</span>
      {move && ' '}
      {move && <small>{move}</small>}
      {after && <Icon name={after} />}
    </button>
  );
}

interface TransportProps {
  at: number;
  last: number;
  playing: boolean;
  onSeek: (at: number) => void;
  onPlay: () => void;
  /** Takes the place of Next. */
  instead?: ReactNode;
}

export function Transport({ at, last, playing, onSeek, onPlay, instead }: TransportProps) {
  return (
    <Controls>
      <Wide icon="prev" disabled={at === 0} onPress={() => onSeek(at - 1)}>
        Prev
      </Wide>
      <Wide icon={playing ? 'pause' : 'play'} look="cream" main={!instead} disabled={last === 0} onPress={onPlay}>
        {playing ? 'Pause' : at >= last ? 'Replay' : 'Play'}
      </Wide>
      {instead ?? (
        <Wide after="next" disabled={at >= last} onPress={() => onSeek(at + 1)}>
          Next
        </Wide>
      )}
    </Controls>
  );
}
