import { useCallback, useEffect, useMemo, useState } from 'react';
import { createEngine } from '../engine/browser.ts';
import type { Engine } from '../engine/engine.ts';
import { parseUci, START_FEN } from '../lib/chess.ts';
import { signed } from '../lib/rating.ts';
import { play, soundFor } from '../lib/sound.ts';
import type { Streak } from '../lib/streak.ts';
import type { EndReason, GameRecord, Outcome, Review as ReviewData, Tag } from '../lib/types.ts';
import { PORTRAIT, useMedia } from '../useMedia.ts';
import { analyzeGame } from '../review/analyze.ts';
import { buildWalkthrough, type Mode, moveNumber } from '../review/walkthrough.ts';
import { type Arrow, Board, type Mark } from './Board.tsx';
import { EvalGraph } from './EvalGraph.tsx';
import { checkedKing } from './Game.tsx';
import { Icon } from './Icon.tsx';
import { MistakeCard } from './MistakeCard.tsx';
import { MoveList, tagClass } from './MoveList.tsx';
import { Controls, Timeline } from './Replay.tsx';
import { StreakBadge } from './StreakBadge.tsx';

const STEP_MS = 1200;
/** A short look at the position before the first move plays itself. */
const LEAD_IN_MS = 420;

type View = { kind: 'game'; count: number } | { kind: 'mistake'; index: number; mode: Mode; step: number };

interface Props {
  record: GameRecord;
  streak: Streak;
  engine: Engine;
  onReviewed: (id: string, review: ReviewData) => void;
  onRematch: () => void;
  onExit: () => void;
}

const HEADLINE: Record<Outcome, string> = { win: 'You won', loss: 'You lost', draw: 'Draw' };
const MARK: Record<Tag, string> = { Blunder: '??', Mistake: '?', 'Missed Win': '?', Inaccuracy: '?!' };
const openMistake = (index: number): View => ({ kind: 'mistake', index, mode: 'why', step: 0 });

function reasonText(outcome: Outcome, reason: EndReason): string {
  switch (reason) {
    case 'timeout':
      return outcome === 'win' ? 'opponent ran out of time' : 'out of time';
    case 'checkmate':
    case 'resignation':
    case 'stalemate':
    case 'repetition':
    case 'fifty-move rule':
    case 'insufficient material':
    case 'agreement':
      return `by ${reason}`;
    default: {
      const unknown: never = reason;
      return unknown;
    }
  }
}

export function Review({ record, streak, engine, onReviewed, onRematch, onExit }: Props) {
  const { moves, color, review } = record;
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<View>(() =>
    review?.moments.length ? openMistake(0) : { kind: 'game', count: moves.length },
  );
  /** The step that autoplay is heading for, or null when it is off. */
  const [autoplay, setAutoplay] = useState<number | null>(null);

  const portrait = useMedia(PORTRAIT);

  const needsReview = !review;
  useEffect(() => {
    if (!needsReview) return;
    let cancelled = false;
    // A second worker halves the wait and is released as soon as the analysis ends.
    const helper = (navigator.hardwareConcurrency ?? 2) > 2 ? createEngine() : null;
    setFailed(false);
    analyzeGame(
      record,
      helper ? [engine, helper] : [engine],
      (fraction) => !cancelled && setProgress(fraction),
      () => cancelled,
    )
      .then((result) => {
        if (cancelled || !result) return;
        onReviewed(record.id, result);
        if (result.moments.length) {
          setView((current) => (current.kind === 'game' && current.count === moves.length ? openMistake(0) : current));
        }
      })
      .catch((error) => {
        if (cancelled) return;
        console.error('Analysis failed', error);
        setFailed(true);
      })
      .finally(() => helper?.dispose());
    return () => {
      cancelled = true;
      engine.stop();
    };
    // The record is fixed for this screen apart from the review this effect adds.
  }, [needsReview, attempt, record.id, engine]);

  const moments = review?.moments ?? [];
  const selected = view.kind === 'mistake' ? view.index : null;
  const moment = selected === null ? undefined : moments[selected];
  const walkthrough = useMemo(() => moment && buildWalkthrough(moves, moment, color), [moment, moves, color]);

  const mode = view.kind === 'mistake' ? view.mode : 'why';
  const line = walkthrough?.[mode];
  const steps = line ?? moves;
  const position = view.kind === 'mistake' ? view.step : view.count;
  const shown = steps[position - 1];
  const highlighted = shown ?? (moment && moves[moment.ply - 1]);

  const go = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(steps.length, next));
      setView((current) => (current.kind === 'mistake' ? { ...current, step: clamped } : { ...current, count: clamped }));
      if (clamped === position + 1) play(soundFor(steps[clamped - 1].san));
    },
    [position, steps],
  );

  useEffect(() => {
    if (autoplay === null) return;
    if (position >= autoplay) {
      setAutoplay(null);
      return;
    }
    const timer = setTimeout(() => go(position + 1), position === 0 ? LEAD_IN_MS : STEP_MS);
    return () => clearTimeout(timer);
  }, [autoplay, position, go]);

  const selectMistake = useCallback((index: number) => {
    setAutoplay(null);
    setView(openMistake(index));
  }, []);
  const selectGame = useCallback((count: number) => {
    setAutoplay(null);
    setView({ kind: 'game', count });
  }, []);
  const selectMode = (next: Mode) => {
    if (selected === null) return;
    setView({ kind: 'mistake', index: selected, mode: next, step: 0 });
    setAutoplay(1);
  };
  const manual = (next: number) => {
    setAutoplay(null);
    go(next);
  };
  const playing = autoplay !== null && autoplay === steps.length;
  const togglePlay = () => {
    if (playing) {
      setAutoplay(null);
      return;
    }
    go(position >= steps.length ? 0 : position + 1);
    setAutoplay(steps.length);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'ArrowLeft') manual(position - 1);
      else if (event.key === 'ArrowRight') manual(position + 1);
      else if (event.key === ' ' && !(event.target instanceof HTMLButtonElement)) togglePlay();
      else if (moments[Number(event.key) - 1]) selectMistake(Number(event.key) - 1);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const { arrows, mark } = useMemo(() => {
    const result: { arrows: Arrow[]; mark: Mark | null } = { arrows: [], mark: null };
    if (!line || !moment) return result;
    const tone = mode === 'why' ? 'played' : 'best';
    const made = position > 0;
    result.arrows = [{ ...parseUci(line[made ? position - 1 : 0].uci), tone, made }];
    if (position === 1) {
      result.mark = { square: parseUci(line[0].uci).to, tone, text: mode === 'why' ? MARK[moment.tag] : '✓' };
    }
    return result;
  }, [line, mode, position, moment]);

  const tags = useMemo(() => new Map(moments.map(({ ply, tag }) => [ply, tag])), [moments]);
  const gamePly = view.kind === 'game' ? view.count : moment ? moment.ply + Math.min(position, 1) : moves.length;
  const delta = record.ratingAfter - record.ratingBefore;

  const next = selected === null ? 0 : selected + 1;
  const hasNext = next < moments.length;
  const forward = hasNext ? (
    <button type="button" className="primary forward" onClick={() => selectMistake(next)}>
      {selected === null ? 'Review mistakes' : 'Next mistake'}
      {!portrait && selected !== null && ` (${next + 1}/${moments.length})`}
      <Icon name="arrow" />
    </button>
  ) : (
    <button type="button" className="primary forward" onClick={onRematch}>
      Rematch
    </button>
  );
  const controls = (
    <Controls current={position} last={steps.length} playing={playing} onStep={manual} onPlay={togglePlay}>
      {portrait && forward}
    </Controls>
  );

  return (
    <main className="screen review">
      <div className="area-board">
        <Board
          fen={shown?.fen ?? walkthrough?.start ?? START_FEN}
          orientation={color}
          lastMove={highlighted ? parseUci(highlighted.uci) : null}
          checkSquare={checkedKing(highlighted)}
          arrows={arrows}
          mark={mark}
        />
      </div>

      <header className={`area-result result-header ${record.outcome}`}>
        <div className="result-text">
          <h1>{HEADLINE[record.outcome]}</h1>
          <p>
            {reasonText(record.outcome, record.reason)}
            <span className="versus-rating"> vs {record.elo}</span>
          </p>
        </div>
        <div className="result-numbers">
          <div className="rating-change" aria-label={`Rating ${record.ratingBefore} to ${record.ratingAfter}`}>
            <span>{record.ratingBefore}</span>
            <span aria-hidden="true">→</span>
            <strong>{record.ratingAfter}</strong>
            <em className={record.outcome}>{signed(delta)}</em>
          </div>
          <StreakBadge streak={streak} compact />
        </div>
        {portrait && (
          <button type="button" className="secondary" onClick={onExit}>
            New game
          </button>
        )}
      </header>

      {review && !portrait && moves.length > 1 && (
        <EvalGraph review={review} current={gamePly} selected={selected} onSelect={selectGame} onMistake={selectMistake} />
      )}

      {moments.length > 0 && (
        <nav className="area-steps stepper" aria-label="Your mistakes, in game order">
          <div className="pills">
            {moments.map((item, index) => (
              <button
                key={item.ply}
                type="button"
                className={tagClass(item.tag)}
                aria-pressed={selected === index}
                onClick={() => selectMistake(index)}
              >
                <b>{index + 1}</b> Move {moveNumber(item.ply)}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="all-moves"
            aria-pressed={view.kind === 'game'}
            onClick={() => selectGame(gamePly)}
          >
            All moves
          </button>
        </nav>
      )}

      {moment && walkthrough && line && selected !== null ? (
        <MistakeCard
          key={moment.ply}
          moment={moment}
          index={selected}
          total={moments.length}
          playedSan={moves[moment.ply].san}
          mode={mode}
          onMode={selectMode}
        >
          <Timeline mode={mode} steps={line} alternative={walkthrough[mode === 'why' ? 'better' : 'why']} current={position} onSelect={manual} />
          {controls}
        </MistakeCard>
      ) : (
        <section className="area-feedback browse">
          {failed ? (
            <div className="analysing">
              <p>The analysis stopped before it finished.</p>
              <button type="button" className="secondary" onClick={() => setAttempt(attempt + 1)}>
                Try again
              </button>
            </div>
          ) : !review ? (
            <div className="analysing" role="status">
              <p>Finding your biggest mistakes</p>
              <div className="progress">
                <span style={{ transform: `scaleX(${progress})` }} />
              </div>
            </div>
          ) : moments.length === 0 ? (
            <p className="note">Nothing to criticise: every move you made matched the engine’s first choice.</p>
          ) : (
            <p className="note">{review.accuracy}% accuracy over the game</p>
          )}
          <MoveList moves={moves} current={gamePly} onSelect={selectGame} tags={tags} />
          {controls}
        </section>
      )}

      {!portrait && (
        <div className={`area-next next${hasNext ? ' more' : ''}`}>
          <button type="button" className="secondary" onClick={onExit}>
            New game
          </button>
          {hasNext && (
            <button type="button" className="secondary" onClick={onRematch}>
              Rematch
            </button>
          )}
          {forward}
        </div>
      )}
    </main>
  );
}
