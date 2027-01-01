import type { Square } from 'chess.js';
import { type MouseEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Engine } from '../engine/engine.ts';
import { openingName } from '../engine/openings.ts';
import { other, parseUci, piecesOf, START_FEN, turnOf } from '../lib/chess.ts';
import { kingMarks } from '../lib/ending.ts';
import { feel } from '../lib/haptics.ts';
import type { Streak } from '../lib/streak.ts';
import type { ActiveGame, EndReason, GameRecord, MoveRecord, Outcome } from '../lib/types.ts';
import { platform } from '../platform.ts';
import type { Analysis } from '../useAnalysis.ts';
import { useEnding } from '../useEnding.ts';
import { useGame, type DrawOffer } from '../useGame.ts';
import { PORTRAIT, useMedia } from '../useMedia.ts';
import { Board } from './Board.tsx';
import { Clock } from './Clock.tsx';
import { GameOver } from './GameOver.tsx';
import { Icon } from './Icon.tsx';
import { MoveList } from './MoveList.tsx';
import { PlayerBar } from './PlayerBar.tsx';

/** Space around the board while it shares a portrait screen with the result. */
const RESULT_MARGIN = 14;

const DRAW_TEXT: Record<Exclude<DrawOffer, 'idle'>, (name: string) => string> = {
  considering: () => 'Considering draw…',
  declined: () => 'Draw declined',
  offered: (name) => `${name} offers a draw`,
};

export interface Result {
  record: GameRecord;
  streak: Streak;
  streakExtended: boolean;
  analysis: Analysis | null;
}

interface Props {
  initial: ActiveGame;
  engine: Engine;
  rating: number;
  sound: boolean;
  onSound: (on: boolean) => void;
  /** Opens the settings sheet, which then takes the place of the sound button. */
  onSettings?: () => void;
  onChange: (game: ActiveGame) => void;
  onFinish: (game: ActiveGame, outcome: Outcome, reason: EndReason) => void;
  /** Set once the game is over and saved. */
  result: Result | null;
  onReview: () => void;
  onRematch: () => void;
  onNewGame: () => void;
}

/** Square of a king in check, read from the SAN suffix of the move that gave it. */
export function checkedKing(move: MoveRecord | { san: string; fen: string } | undefined): Square | null {
  if (!move || !/[+#]/.test(move.san)) return null;
  const turn = turnOf(move.fen);
  return piecesOf(move.fen).find((piece) => piece.type === 'k' && piece.color === turn)?.square ?? null;
}

export function Game({
  initial,
  engine,
  rating,
  sound,
  onSound,
  onSettings,
  onChange,
  onFinish,
  result,
  onReview,
  onRematch,
  onNewGame,
}: Props) {
  const { game, ending, turn, userTurn, turnStart, pausedAt, destinations, commit, resign, offerDraw, drawOffer, persona } = useGame({
    initial,
    engine,
    onChange,
    onFinish,
  });
  const { moves, color, clocks } = game;
  const [orientation, setOrientation] = useState(color);
  const [confirming, setConfirming] = useState(false);
  const [viewed, setViewed] = useState<number | null>(null);
  const [seen, setSeen] = useState(moves.length);
  const [peeking, setPeeking] = useState(false);
  const stage = useEnding(ending);
  const portrait = useMedia(PORTRAIT);
  const screenRef = useRef<HTMLElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const revealed = result !== null && stage === 'result';
  const showing = revealed && !peeking;

  // A new move always brings the board back to the live position.
  if (seen !== moves.length) {
    setSeen(moves.length);
    setViewed(null);
  }

  // So does the end of the game, which can come from the clock.
  useEffect(() => {
    if (ending) setViewed(null);
  }, [ending]);

  // Measure the card, so the board can make room for it and stay whole.
  useLayoutEffect(() => {
    const screen = screenRef.current;
    const card = cardRef.current;
    if (!revealed || !screen || !card) return;
    const fit = () => {
      const board = screen.querySelector<HTMLElement>('.area-board')!;
      const style = getComputedStyle(screen);
      const top = Math.max(parseFloat(style.paddingTop) + RESULT_MARGIN, parseFloat(style.getPropertyValue('--clear-top')) || 0);
      const room = card.offsetTop - RESULT_MARGIN - top;
      const scale = Math.min(1, (screen.clientWidth - 2 * RESULT_MARGIN) / board.offsetWidth, room / board.offsetHeight);
      const shift = top + (room - board.offsetHeight * scale) / 2 - board.offsetTop;
      screen.style.setProperty('--card-height', `${card.offsetHeight}px`);
      screen.style.setProperty('--board-scale', scale.toFixed(4));
      screen.style.setProperty('--board-shift', `${shift.toFixed(1)}px`);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(screen);
    observer.observe(card);
    return () => observer.disconnect();
  }, [revealed]);

  const count = viewed ?? moves.length;
  const live = count === moves.length;
  const shown = moves[count - 1];
  const fen = shown?.fen ?? START_FEN;
  const opening = useMemo(() => openingName(moves.map((move) => move.san)), [moves]);

  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setConfirming(false), 3500);
    return () => clearTimeout(timer);
  }, [confirming]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'ArrowLeft') setViewed(Math.max(0, count - 1));
      else if (event.key === 'ArrowRight') setViewed(count + 1 >= moves.length ? null : count + 1);
      else if (event.key === 'f') setOrientation(other);
      else if (event.key === 'Escape' && showing) setPeeking(true);
      else if (event.key === 'Escape' && revealed) showResult();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [count, moves.length, revealed, showing]);

  const kings = useMemo(
    () => (ending && live && (stage === 'settled' || stage === 'result') ? kingMarks(fen, color, ending) : undefined),
    [ending, live, stage, fen, color],
  );
  const showResult = () => {
    setPeeking(false);
    setViewed(null);
  };
  const dismissOutside = (event: MouseEvent) => {
    if (portrait && showing && !cardRef.current?.contains(event.target as Node)) setPeeking(true);
  };

  const opponent = other(color);
  const bar = (side: typeof color) => (
    <PlayerBar
      className={side === orientation ? 'area-bottom' : 'area-top'}
      name={side === color ? platform.playerName : persona.name}
      rating={side !== color ? game.elo : result && !revealed ? result.record.ratingBefore : rating}
      color={side}
      fen={fen}
    >
      <Clock
        base={clocks[side]}
        since={turn === side && !ending ? turnStart : null}
        pausedAt={pausedAt}
        label={side === color ? 'Your time' : 'Opponent time'}
      />
    </PlayerBar>
  );

  return (
    <main
      ref={screenRef}
      className={`screen game${ending ? ' over' : ''}${showing ? ' showing-result' : ''}`}
      data-turn={ending ? 'over' : userTurn ? 'user' : 'engine'}
      onClick={dismissOutside}
    >
      <h1 className="visually-hidden">
        Game against {persona.name} {game.elo}
      </h1>
      <div className="area-board">
        <Board
          fen={fen}
          orientation={orientation}
          lastMove={shown ? parseUci(shown.uci) : null}
          checkSquare={ending && live ? null : checkedKing(shown)}
          destinations={live && !ending ? destinations : undefined}
          onMove={commit}
          final={ending !== null && live}
          kings={kings}
        />
      </div>
      {bar(opponent)}
      <section className="area-moves">
        <div className="moves-header">
          <span>{opening ?? (moves.length ? 'Moves' : color === 'w' ? 'Your move' : 'White to move')}</span>
          {!live && (
            <button type="button" className="text-button" onClick={() => setViewed(null)}>
              {ending ? 'Final position' : 'Back to live'}
            </button>
          )}
          {live && !ending && drawOffer !== 'idle' && <span role="status">{DRAW_TEXT[drawOffer](persona.name)}</span>}
        </div>
        <MoveList
          moves={moves}
          current={count}
          onSelect={(next) => {
            if (next !== count) feel.step();
            setViewed(next === moves.length ? null : next);
          }}
        />
      </section>
      {revealed ? (
        <div className={`area-actions actions over-peek${showing ? ' hidden' : ''}`} inert={showing}>
          <button type="button" onClick={() => setOrientation(other)} aria-label="Flip board">
            <Icon name="flip" />
            <span>Flip</span>
          </button>
          <button type="button" className="show-result" onClick={showResult}>
            Show result
          </button>
        </div>
      ) : (
        <div className={`area-actions actions${ending ? ' hidden' : ''}`} inert={ending !== null}>
          <button type="button" onClick={() => setOrientation(other)} aria-label="Flip board">
            <Icon name="flip" />
            <span>Flip</span>
          </button>
          {onSettings ? (
            <button type="button" onClick={onSettings} aria-label="Settings">
              <Icon name="settings" />
              <span>Settings</span>
            </button>
          ) : (
            <button type="button" onClick={() => onSound(!sound)} aria-label={sound ? 'Mute sounds' : 'Turn sounds on'}>
              <Icon name={sound ? 'sound' : 'muted'} />
              <span>{sound ? 'Sound' : 'Muted'}</span>
            </button>
          )}
          <button
            type="button"
            className={drawOffer === 'offered' ? 'accept' : undefined}
            onClick={offerDraw}
            disabled={!userTurn || drawOffer === 'declined' || drawOffer === 'considering'}
            aria-label={drawOffer === 'offered' ? 'Accept the draw' : 'Offer a draw'}
          >
            <Icon name="draw" />
            <span>{drawOffer === 'offered' ? 'Accept' : 'Draw'}</span>
          </button>
          <button
            type="button"
            className={confirming ? 'danger' : undefined}
            onClick={() => (confirming ? resign() : setConfirming(true))}
          >
            <Icon name="flag" />
            <span>{confirming ? 'Confirm' : 'Resign'}</span>
          </button>
        </div>
      )}
      {bar(color)}
      {revealed && (
        <GameOver
          ref={cardRef}
          record={result.record}
          streak={result.streak}
          streakExtended={result.streakExtended}
          analysis={result.analysis}
          away={peeking}
          dismissLabel={portrait ? 'View board' : 'View moves'}
          onDismiss={() => setPeeking(true)}
          onReview={onReview}
          onRematch={onRematch}
          onNewGame={onNewGame}
        />
      )}
    </main>
  );
}
