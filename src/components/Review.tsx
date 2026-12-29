import { useCallback, useEffect, useMemo, useState } from 'react';
import { createEngine } from '../engine/browser.ts';
import type { Engine } from '../engine/engine.ts';
import { moveLabel, other, parseUci, playLine, START_FEN } from '../lib/chess.ts';
import { signed } from '../lib/rating.ts';
import { play, soundFor } from '../lib/sound.ts';
import type { Streak } from '../lib/streak.ts';
import type { EndReason, GameRecord, Moment, Outcome, Review as ReviewData, Tag } from '../lib/types.ts';
import { PORTRAIT, useMedia } from '../useMedia.ts';
import { analyzeGame, winPercent } from '../review/analyze.ts';
import { formatScore } from '../review/explain.ts';
import { type Arrow, Board, type Mark } from './Board.tsx';
import { checkedKing } from './Game.tsx';
import { Icon } from './Icon.tsx';
import { MoveList, tagClass } from './MoveList.tsx';
import { StreakBadge } from './StreakBadge.tsx';

const LINE_PLIES = 6;
const STEP_MS = 950;

type LineKind = 'played' | 'best';
type View = { kind: 'game'; count: number } | { kind: 'moment'; index: number; line: LineKind; step: number };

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
    review?.moments.length ? { kind: 'moment', index: 0, line: 'played', step: 0 } : { kind: 'game', count: moves.length },
  );
  const [tab, setTab] = useState<'moments' | 'moves'>('moments');
  const [playing, setPlaying] = useState(false);
  const [orientation, setOrientation] = useState(color);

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
          setView((current) =>
            current.kind === 'game' && current.count === moves.length
              ? { kind: 'moment', index: 0, line: 'played', step: 0 }
              : current,
          );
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
  const moment = view.kind === 'moment' ? moments[view.index] : undefined;

  const lines = useMemo(() => {
    if (!moment) return null;
    const start = moves[moment.ply - 1]?.fen ?? START_FEN;
    return {
      start,
      played: moves.slice(moment.ply, moment.ply + LINE_PLIES).map(({ san, uci, fen }) => ({ san, uci, fen })),
      best: playLine(start, moment.bestLine).map(({ san, uci, fen }) => ({ san, uci, fen })),
    };
  }, [moment, moves]);

  const steps = view.kind === 'moment' && lines ? lines[view.line] : moves;
  const position = view.kind === 'moment' ? view.step : view.count;
  const shown = steps[position - 1];
  const before = view.kind === 'moment' && moment ? moves[moment.ply - 1] : undefined;
  const highlighted = shown ?? before;
  const fen = shown?.fen ?? lines?.start ?? START_FEN;

  const go = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(steps.length, next));
      setView((current) => (current.kind === 'moment' ? { ...current, step: clamped } : { ...current, count: clamped }));
      if (clamped === position + 1) play(soundFor(steps[clamped - 1].san));
    },
    [position, steps],
  );

  useEffect(() => {
    if (!playing) return;
    if (position >= steps.length) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => go(position + 1), STEP_MS);
    return () => clearTimeout(timer);
  }, [playing, position, steps.length, go]);

  const selectMoment = useCallback((index: number) => {
    setPlaying(false);
    setTab('moments');
    setView({ kind: 'moment', index, line: 'played', step: 0 });
  }, []);
  const selectGame = useCallback((count: number) => {
    setPlaying(false);
    setView({ kind: 'game', count });
  }, []);
  const selectLine = (line: LineKind, step = 0) => {
    if (view.kind === 'moment') setView({ ...view, line, step });
  };
  const manual = (next: number) => {
    setPlaying(false);
    go(next);
  };
  const togglePlay = () => {
    if (!playing && position >= steps.length) go(0);
    setPlaying(!playing);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'ArrowLeft') manual(position - 1);
      else if (event.key === 'ArrowRight') manual(position + 1);
      else if (event.key === ' ' && !(event.target instanceof HTMLButtonElement)) togglePlay();
      else if (event.key === 'f') setOrientation(other);
      else if (moments[Number(event.key) - 1]) selectMoment(Number(event.key) - 1);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const { arrows, mark } = useMemo(() => {
    const result: { arrows: Arrow[]; mark: Mark | null } = { arrows: [], mark: null };
    if (view.kind !== 'moment' || !moment) return result;
    const played = parseUci(moves[moment.ply].uci);
    if (view.step === 0) {
      result.arrows = [
        { ...played, tone: 'played' },
        { ...parseUci(moment.bestUci), tone: 'best' },
      ];
    } else if (view.step === 1) {
      result.mark =
        view.line === 'played'
          ? { square: played.to, tone: 'played', text: MARK[moment.tag] }
          : { square: parseUci(moment.bestUci).to, tone: 'best', text: '✓' };
      // When the opponent did not punish the move, show what he got away with.
      if (view.line === 'played' && moment.refutation && moment.refutation !== moves[moment.ply + 1]?.uci) {
        result.arrows = [{ ...parseUci(moment.refutation), tone: 'threat' }];
      }
    }
    return result;
  }, [view, moment, moves]);

  const tags = useMemo(() => new Map(moments.map(({ ply, tag }) => [ply, tag])), [moments]);
  const gamePly =
    view.kind === 'game' ? view.count : moment ? moment.ply + (view.line === 'played' ? view.step : 0) : moves.length;
  const delta = record.ratingAfter - record.ratingBefore;

  return (
    <main className="screen review">
      <div className="area-board">
        <Board
          fen={fen}
          orientation={orientation}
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
        <EvalGraph review={review} current={gamePly} onSelect={selectGame} onMoment={selectMoment} />
      )}

      <section className="area-feedback feedback">
        {portrait && moments.length > 0 ? (
          <div className="segmented pills" role="group" aria-label="Key moments and moves">
            {moments.map((item, index) => (
              <button
                key={item.ply}
                type="button"
                className={tagClass(item.tag)}
                aria-pressed={tab === 'moments' && view.kind === 'moment' && view.index === index}
                onClick={() => selectMoment(index)}
              >
                <b>{item.tag}</b>
                <span>
                  {moveLabel(item.ply)} {moves[item.ply].san}
                </span>
              </button>
            ))}
            <button type="button" aria-pressed={tab === 'moves'} onClick={() => setTab('moves')}>
              Moves
            </button>
          </div>
        ) : (
          <div className="feedback-tabs">
            <div className="tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === 'moments'} onClick={() => setTab('moments')}>
                Key moments
              </button>
              <button type="button" role="tab" aria-selected={tab === 'moves'} onClick={() => setTab('moves')}>
                All moves
              </button>
            </div>
            {review && <span className="accuracy">{review.accuracy}% accuracy</span>}
          </div>
        )}

        {tab === 'moves' ? (
          <MoveList moves={moves} current={gamePly} onSelect={selectGame} tags={tags} />
        ) : review ? (
          portrait && moment ? (
            <article key={moment.ply} className="moment" data-testid="feedback-detail">
              <h2>{moment.title}</h2>
              <p>{moment.body}</p>
              <p className="lesson">{moment.lesson}</p>
            </article>
          ) : moments.length ? (
            <div className="cards">
              {moments.map((item, index) => (
                <MomentCard
                  key={item.ply}
                  moment={item}
                  index={index}
                  playedSan={moves[item.ply].san}
                  open={view.kind === 'moment' && view.index === index}
                  onOpen={selectMoment}
                />
              ))}
              {moments.length < 3 && <p className="note">This game was too short for three moments.</p>}
            </div>
          ) : (
            <p className="note">Nothing to criticise: every move you made matched the engine’s first choice.</p>
          )
        ) : failed ? (
          <div className="analysing">
            <p>The analysis stopped before it finished.</p>
            <button type="button" className="secondary" onClick={() => setAttempt(attempt + 1)}>
              Try again
            </button>
          </div>
        ) : (
          <div className="analysing" role="status">
            <p>Finding your three key moments</p>
            <div className="progress">
              <span style={{ transform: `scaleX(${progress})` }} />
            </div>
          </div>
        )}
      </section>

      <div className="area-replay replay">
        {view.kind === 'moment' && lines && moment && (
          <>
            <div className="segmented lines" role="group" aria-label="Line to replay">
              <button
                type="button"
                className="played"
                aria-pressed={view.line === 'played'}
                onClick={() => {
                  setPlaying(false);
                  selectLine('played');
                }}
              >
                Your move <span>{formatScore(moment.after)}</span>
              </button>
              <button
                type="button"
                className="best"
                aria-pressed={view.line === 'best'}
                onClick={() => {
                  setPlaying(false);
                  selectLine('best');
                }}
              >
                Best line <span>{formatScore(moment.before)}</span>
              </button>
            </div>
            {!portrait && (
              <ol className="line" aria-label={view.line === 'played' ? 'What happened' : 'Engine line'}>
                {steps.map((step, i) => (
                  <li key={i}>
                    {(i === 0 || (moment.ply + i) % 2 === 0) && <span>{moveLabel(moment.ply + i)}</span>}
                    <button type="button" aria-current={position === i + 1 ? 'step' : undefined} onClick={() => manual(i + 1)}>
                      {step.san}
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
        <div className="transport">
          <button type="button" aria-label="Go to start" disabled={position === 0} onClick={() => manual(0)}>
            <Icon name="first" />
          </button>
          <button type="button" aria-label="Step back" disabled={position === 0} onClick={() => manual(position - 1)}>
            <Icon name="prev" />
          </button>
          <button type="button" className="play" aria-label={playing ? 'Pause' : 'Play'} onClick={togglePlay}>
            <Icon name={playing ? 'pause' : 'play'} />
          </button>
          <button
            type="button"
            aria-label="Step forward"
            disabled={position >= steps.length}
            onClick={() => manual(position + 1)}
          >
            <Icon name="next" />
          </button>
          <button type="button" aria-label="Go to end" disabled={position >= steps.length} onClick={() => manual(steps.length)}>
            <Icon name="last" />
          </button>
        </div>
      </div>

      {!portrait && (
        <div className="area-next next">
          <button type="button" className="secondary" onClick={onExit}>
            New game
          </button>
          <button type="button" className="primary" onClick={onRematch}>
            Rematch
          </button>
        </div>
      )}
    </main>
  );
}

interface CardProps {
  moment: Moment;
  index: number;
  playedSan: string;
  open: boolean;
  onOpen: (index: number) => void;
}

function MomentCard({ moment, index, playedSan, open, onOpen }: CardProps) {
  return (
    <article className={`card ${tagClass(moment.tag)}${open ? ' open' : ''}`} data-testid="feedback-card">
      <button type="button" className="card-head" aria-expanded={open} onClick={() => onOpen(index)}>
        <span className="card-tag">{moment.tag}</span>
        <span className="card-title">{moment.title}</span>
        <span className="card-move">
          {moveLabel(moment.ply)} {playedSan}
        </span>
      </button>
      {open && (
        <div className="card-body">
          <p className="compare">
            <span className="played">
              You played <b>{playedSan}</b>
            </span>
            <span className="best">
              Stronger <b>{moment.bestSan}</b>
            </span>
          </p>
          <p>{moment.body}</p>
          <p className="lesson">{moment.lesson}</p>
        </div>
      )}
    </article>
  );
}

interface GraphProps {
  review: ReviewData;
  current: number;
  onSelect: (count: number) => void;
  onMoment: (index: number) => void;
}

function EvalGraph({ review, current, onSelect, onMoment }: GraphProps) {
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
            style={{ left: `${x}%`, top: `${y}%` }}
            aria-label={`${moment.tag} on move ${moveLabel(moment.ply)}`}
            onClick={() => onMoment(index)}
          />
        );
      })}
    </div>
  );
}
