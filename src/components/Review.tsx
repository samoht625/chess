import type { Square } from 'chess.js';
import { type PointerEvent, type RefObject, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Engine } from '../engine/engine.ts';
import { parseUci, turnOf } from '../lib/chess.ts';
import { feel } from '../lib/haptics.ts';
import { play } from '../lib/sound.ts';
import type { Streak } from '../lib/streak.ts';
import type { GameRecord } from '../lib/types.ts';
import { isSuspended, onSuspend } from '../platform.ts';
import { LIVE_MS, LIVE_MS_TOUCH } from '../review/config.ts';
import * as L from '../review/lesson.ts';
import * as N from '../review/lines.ts';
import type { Drawing } from '../review/marks.ts';
import { withResult, withReviewed } from '../review/recap.ts';
import { Session } from '../review/session.ts';
import { board, memo } from '../review/threats.ts';
import { viewOf } from '../review/view.ts';
import { moveNumber, numbered } from '../review/walkthrough.ts';
import type { Analysis } from '../useAnalysis.ts';
import { Board, type Destination } from './Board.tsx';
import { CoachCard } from './CoachCard.tsx';
import { EvalGraph } from './EvalGraph.tsx';
import { Icon } from './Icon.tsx';
import { tagClass } from './MoveList.tsx';
import { Advantage, Caption, Controls, StepButton, Trail, Transport, Wide } from './Replay.tsx';

interface Props {
  record: GameRecord;
  games: GameRecord[];
  engine: Engine;
  streak: Streak;
  /** The analysis of this game, when one has run since the page loaded. */
  analysis: Analysis | null;
  onAnalyze: (record: GameRecord) => void;
  onSave: (id: string, change: (record: GameRecord) => GameRecord) => void;
  onRematch: () => void;
  onExit: () => void;
}

const destinationsIn = memo((fen) => {
  const map = new Map<Square, Destination[]>();
  for (const move of board(fen).moves({ verbose: true })) {
    const list = map.get(move.from) ?? [];
    if (!list.some(({ to }) => to === move.to)) {
      list.push({ to: move.to, capture: Boolean(move.captured), promotion: Boolean(move.promotion) });
    }
    map.set(move.from, list);
  }
  return map;
}, 200);

/** Keeps the same object while its content stays the same, so the board is not redrawn for nothing. */
function useStable<T>(value: T): T {
  const key = JSON.stringify(value);
  return useMemo(() => value, [key]);
}

function useSwipe(session: Session) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  return {
    onPointerDown: (event: PointerEvent) => {
      const target = event.target as Element;
      start.current =
        event.pointerType !== 'mouse' && target.closest('[data-swipe]') && !target.closest('button')
          ? { x: event.clientX, y: event.clientY, t: event.timeStamp }
          : null;
    },
    onPointerUp: (event: PointerEvent) => {
      const from = start.current;
      start.current = null;
      if (!from) return;
      const dx = event.clientX - from.x;
      const dy = event.clientY - from.y;
      if (Math.abs(dx) < 40 || Math.abs(dy) >= 30 || event.timeStamp - from.t > 500) return;
      if (dx < 0) session.forward();
      else session.back();
    },
    onPointerCancel: () => void (start.current = null),
  };
}

function useKeys(session: Session, root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    // A button reached with Tab keeps Space and Enter for itself; one left focused by a click does not.
    let tabbing = false;
    const onPointer = () => void (tabbing = false);
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'Tab') tabbing = true;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const open = session.lesson;
      switch (key) {
        case 'ArrowLeft':
          session.back();
          break;
        case 'ArrowRight':
          session.forward();
          break;
        case 'Home':
          session.reset();
          break;
        case 'Backspace':
          session.retry();
          break;
        case 'Escape':
          session.comeBack();
          break;
        case 'h':
          session.hint();
          break;
        case 's':
          if (open && !N.exploring(open.state.nav)) session.showMe();
          break;
        case 'r':
          session.go({ kind: 'recap' });
          break;
        case 'g':
          session.go({ kind: 'game' });
          break;
        case '1':
        case '2':
        case '3':
          session.go({ kind: 'lesson', index: Number(key) - 1 });
          break;
        case ' ':
        case 'Enter': {
          if (tabbing && event.target instanceof HTMLButtonElement) return;
          const main = root.current?.querySelector<HTMLButtonElement>('[data-main]');
          if (!main) return;
          if (!event.repeat) main.click();
          break;
        }
        default:
          return;
      }
      event.preventDefault();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      // Buttons press on the release of Space.
      if (event.key === ' ' && !tabbing && root.current?.querySelector('[data-main]')) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointerdown', onPointer, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointerdown', onPointer, true);
    };
  }, [session, root]);
}

export function Review({ record, games, engine, streak, analysis, onAnalyze, onSave, onRematch, onExit }: Props) {
  const [session] = useState(
    () =>
      new Session(
        record,
        engine,
        {
          sound: play,
          feel: (moment) => feel[moment](),
          onResult: (index, result) => onSave(record.id, (game) => withResult(game, index, result)),
          onReviewed: (at) => onSave(record.id, (game) => withReviewed(game, at)),
        },
        window.matchMedia('(pointer: coarse)').matches ? LIVE_MS_TOUCH : LIVE_MS,
      ),
  );
  const state = useSyncExternalStore(session.subscribe, session.snapshot);
  useSyncExternalStore(session.live.subscribe, session.live.snapshot);
  const root = useRef<HTMLElement>(null);
  const [preview, setPreview] = useState<string | null>(null);

  // The analysis usually started when the game ended, and then this leaves it running.
  useEffect(() => {
    if (!record.review && !analysis?.failed) onAnalyze(record);
  }, []);

  useEffect(() => session.update(record), [session, record]);

  useEffect(() => {
    session.start();
    const onVisibility = () => session.pause(document.visibilityState === 'hidden' || isSuspended());
    document.addEventListener('visibilitychange', onVisibility);
    const off = onSuspend((paused) => {
      if (paused && session.state.autoplay) session.toggleAutoplay();
      session.pause(paused);
    });
    return () => {
      off();
      document.removeEventListener('visibilitychange', onVisibility);
      session.close();
    };
  }, [session]);

  useKeys(session, root);
  const swipe = useSwipe(session);

  const view = viewOf(session);
  const { place } = state;
  const open = session.lesson;
  const { review } = session;

  useEffect(() => setPreview(null), [view.fen]);

  let drawing: Drawing = view.drawing;
  if (preview && view.interactive && !open?.state.attempt && (!open || N.exploring(open.state.nav))) {
    const { from, to } = parseUci(preview);
    drawing = {
      ...drawing,
      arrows: [...drawing.arrows.filter((a) => a.style === 'threat'), { from, to, tone: turnOf(view.fen) === session.user ? 'best' : 'played' }],
    };
  }
  const stable = useStable(drawing);
  const lastMove = useStable(view.lastMove);
  const trail = useStable(view.trail);

  const selectGame = useCallback((count: number) => session.go({ kind: 'game' }, count), [session]);
  const selectLesson = useCallback((index: number) => session.go({ kind: 'lesson', index }), [session]);

  const graph = review && record.moves.length > 1;
  const progress = analysis?.progress ?? 0;
  const failed = !review && (analysis?.failed ?? false);
  const waiting = place.kind === 'waiting';

  return (
    <main
      ref={root}
      className={`screen review${graph && !waiting ? '' : ' no-graph'}${place.kind === 'recap' ? ' summary' : ''}${waiting ? ' waiting' : ''}`}
      data-place={place.kind}
      {...swipe}
    >
      <h1 className="visually-hidden">Review of your game against {session.opponent}</h1>
      <header className="topbar">
        <button type="button" className="close" aria-label="Close the review" onClick={onExit}>
          <Icon name="close" />
        </button>
        {waiting ? (
          <div className="steps">
            <span className="progress-pill">{review ? 'Review ready' : failed ? 'Review' : `Review · ${Math.round(progress * 100)}%`}</span>
          </div>
        ) : (
          <nav className="steps" aria-label="Your mistakes, in game order">
            {session.lessons.map(({ moment }, index) => {
              const current = open?.lesson.index === index;
              const done = session.isFinished(index);
              return (
                <button
                  key={moment.ply}
                  type="button"
                  className={`pill ${tagClass(moment.tag)}${done ? ' finished' : current ? '' : ' todo'}`}
                  aria-current={current ? 'step' : undefined}
                  aria-label={`Mistake ${index + 1}, move ${moveNumber(moment.ply)}${done ? ', done' : ''}`}
                  onClick={() => selectLesson(index)}
                >
                  <b>{index + 1}</b>
                  {current && <span>Move {moveNumber(moment.ply)}</span>}
                  {done && !current && <Icon name="check" />}
                </button>
              );
            })}
            <button
              type="button"
              className="recap"
              aria-label="Recap"
              aria-current={place.kind === 'recap' ? 'step' : undefined}
              onClick={() => session.go({ kind: 'recap' })}
            >
              <Icon name="star" />
              <span>Recap</span>
            </button>
          </nav>
        )}
        <button type="button" className="whole" aria-pressed={waiting || place.kind === 'game'} onClick={() => session.go({ kind: 'game' })}>
          <Icon name="list" />
          Game
        </button>
      </header>

      <section className="stage">
        <Board
          fen={view.fen}
          orientation={session.user}
          lastMove={lastMove}
          checkSquare={view.check}
          destinations={view.interactive ? destinationsIn(view.fen) : undefined}
          onMove={session.play}
          onTouch={view.touchable ? session.retry : undefined}
          arrows={stable.arrows}
          marks={stable.marks}
          rings={stable.rings}
          swing={stable.swing}
          awaiting={view.awaiting}
          reviewing
        />
        <div className="dock">
          <Advantage score={view.score} end={view.end} thinking={view.thinking} user={session.user} opponent={session.opponent} />
          <Caption caption={view.caption} />
          <Trail trail={trail} onSeek={session.seek} />
        </div>
      </section>

      {graph && !waiting && (
        <EvalGraph review={review} current={view.graphAt} selected={open?.lesson.index ?? null} onSelect={selectGame} onMistake={selectLesson} />
      )}

      <CoachCard
        session={session}
        record={record}
        games={games}
        streak={streak}
        progress={progress}
        failed={failed}
        onRetry={() => onAnalyze(record)}
        onPreview={setPreview}
      />

      <ReviewControls session={session} onRematch={onRematch} onExit={onExit} />
    </main>
  );
}

function ReviewControls({ session, onRematch, onExit }: { session: Session; onRematch: () => void; onExit: () => void }) {
  const { place, autoplay } = session.state;
  const { nav } = session;
  const open = session.lesson;
  const backButtons = (
    <>
      <StepButton icon="reset" label={`Back to move ${moveNumber(nav.line.path.length)}`} disabled={nav.at === 0} onPress={session.reset} />
      <StepButton icon="prev" label="Back one move" disabled={nav.at === 0} onPress={session.back} />
    </>
  );

  if (N.exploring(nav)) {
    const next = session.engineMove();
    const stuck = !N.canGoOn(nav) || session.live.failed;
    return (
      <Controls>
        {backButtons}
        <Wide look={next ? 'cream' : undefined} after={next ? 'next' : undefined} move={next ? numbered(N.plyOfCursor(nav), next.san) : undefined} main disabled={!next} onPress={session.playEngine}>
          {next || stuck ? 'Play' : 'Thinking…'}
        </Wide>
      </Controls>
    );
  }

  if (open) {
    const { lesson, state } = open;
    const { phase, attempt } = state;
    if (phase === 'reply' || phase === 'better') {
      const { hints, misses } = state[phase];
      const show = (
        <Wide icon="eye" look={misses >= 2 ? 'cream' : attempt?.outcome === 'fail' ? 'quiet' : undefined} disabled={L.isChecking(state)} onPress={session.showMe}>
          Show me
        </Wide>
      );
      if (attempt?.outcome) {
        return (
          <Controls>
            {show}
            {attempt.outcome === 'fail' && (
              <Wide look="quiet" after="next" onPress={session.seeLine}>
                See the line
              </Wide>
            )}
            <Wide look="primary" main onPress={session.retry}>
              Try again
            </Wide>
          </Controls>
        );
      }
      return (
        <Controls>
          <Wide icon="bulb" disabled={hints >= 2 || L.isChecking(state)} onPress={session.hint}>
            {hints === 0 ? 'Hint' : hints === 1 ? 'Another hint' : 'No more hints'}
          </Wide>
          {show}
        </Controls>
      );
    }
    if (phase === 'punish') {
      const next = N.nextOf(nav);
      return (
        <Controls>
          {backButtons}
          {next ? (
            <Wide look="cream" after="next" move={numbered(N.plyOfCursor(nav), next.san)} main onPress={session.forward}>
              Next
            </Wide>
          ) : (
            <Wide look="primary" after="arrow" main onPress={session.toBetter}>
              Find a better move
            </Wide>
          )}
        </Controls>
      );
    }
    return (
      <Controls>
        {backButtons}
        <StepButton icon="next" label="Forward one move" disabled={!session.canForward} onPress={session.forward} />
        <Wide look="primary" after="arrow" main onPress={() => session.nextLesson()}>
          {lesson.index + 1 < session.lessons.length ? 'Next mistake' : 'Recap'}
        </Wide>
      </Controls>
    );
  }

  if (place.kind === 'recap') {
    return (
      <Controls>
        <Wide onPress={onExit}>New game</Wide>
        <Wide look="primary" onPress={onRematch}>
          Rematch
        </Wide>
      </Controls>
    );
  }

  return (
    <Transport
      at={nav.at}
      last={nav.line.moves.length}
      playing={autoplay}
      onSeek={session.seek}
      onPlay={session.toggleAutoplay}
      instead={
        place.kind === 'waiting' && session.review ? (
          <Wide look="primary" main onPress={() => session.begin()}>
            Start the review
          </Wide>
        ) : undefined
      }
    />
  );
}
