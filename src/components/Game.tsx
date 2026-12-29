import type { Square } from 'chess.js';
import { useEffect, useMemo, useState } from 'react';
import type { Engine } from '../engine/engine.ts';
import { openingName } from '../engine/openings.ts';
import { other, parseUci, piecesOf, START_FEN, turnOf } from '../lib/chess.ts';
import type { ActiveGame, EndReason, MoveRecord, Outcome } from '../lib/types.ts';
import { useGame } from '../useGame.ts';
import { Board } from './Board.tsx';
import { Clock } from './Clock.tsx';
import { Icon } from './Icon.tsx';
import { MoveList } from './MoveList.tsx';
import { PlayerBar } from './PlayerBar.tsx';

interface Props {
  initial: ActiveGame;
  engine: Engine;
  rating: number;
  sound: boolean;
  onSound: (on: boolean) => void;
  onChange: (game: ActiveGame) => void;
  onFinish: (game: ActiveGame, outcome: Outcome, reason: EndReason) => void;
}

/** Square of a king in check, read from the SAN suffix of the move that gave it. */
export function checkedKing(move: MoveRecord | { san: string; fen: string } | undefined): Square | null {
  if (!move || !/[+#]/.test(move.san)) return null;
  const turn = turnOf(move.fen);
  return piecesOf(move.fen).find((piece) => piece.type === 'k' && piece.color === turn)?.square ?? null;
}

export function Game({ initial, engine, rating, sound, onSound, onChange, onFinish }: Props) {
  const { game, turn, userTurn, turnStart, destinations, commit, resign, offerDraw, drawOffer } = useGame({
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

  // A new move always brings the board back to the live position.
  if (seen !== moves.length) {
    setSeen(moves.length);
    setViewed(null);
  }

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
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [count, moves.length]);

  const opponent = other(color);
  const bar = (side: typeof color) => (
    <PlayerBar
      className={side === orientation ? 'area-bottom' : 'area-top'}
      name={side === color ? 'Tido' : 'Stockfish'}
      rating={side === color ? rating : game.elo}
      color={side}
      fen={fen}
    >
      <Clock
        base={clocks[side]}
        since={turn === side ? turnStart : null}
        label={side === color ? 'Your time' : 'Opponent time'}
      />
    </PlayerBar>
  );

  return (
    <main className="screen game" data-turn={userTurn ? 'user' : 'engine'}>
      <h1 className="visually-hidden">Game against Stockfish {game.elo}</h1>
      <div className="area-board">
        <Board
          fen={fen}
          orientation={orientation}
          lastMove={shown ? parseUci(shown.uci) : null}
          checkSquare={checkedKing(shown)}
          destinations={live ? destinations : undefined}
          onMove={commit}
        />
      </div>
      {bar(opponent)}
      <section className="area-moves">
        <div className="moves-header">
          <span>{opening ?? (moves.length ? 'Moves' : color === 'w' ? 'Your move' : 'White to move')}</span>
          {!live && (
            <button type="button" className="text-button" onClick={() => setViewed(null)}>
              Back to live
            </button>
          )}
          {live && drawOffer === 'declined' && <span role="status">Draw declined</span>}
        </div>
        <MoveList moves={moves} current={count} onSelect={(next) => setViewed(next === moves.length ? null : next)} />
      </section>
      <div className="area-actions actions">
        <button type="button" onClick={() => setOrientation(other)} aria-label="Flip board">
          <Icon name="flip" />
          <span>Flip</span>
        </button>
        <button type="button" onClick={() => onSound(!sound)} aria-label={sound ? 'Mute sounds' : 'Turn sounds on'}>
          <Icon name={sound ? 'sound' : 'muted'} />
          <span>{sound ? 'Sound' : 'Muted'}</span>
        </button>
        <button type="button" onClick={offerDraw} disabled={!userTurn || drawOffer === 'declined'} aria-label="Offer a draw">
          <Icon name="draw" />
          <span>Draw</span>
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
      {bar(color)}
    </main>
  );
}
