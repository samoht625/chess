import { useState } from 'react';
import { clampElo, levelName, MAX_ELO, MIN_ELO, PRESETS, signed } from '../lib/rating.ts';
import { START_FEN } from '../lib/chess.ts';
import type { Saved } from '../lib/storage.ts';
import type { Color, GameRecord } from '../lib/types.ts';
import { Board } from './Board.tsx';
import { Icon } from './Icon.tsx';
import { Piece } from './Piece.tsx';
import { StreakBadge } from './StreakBadge.tsx';

interface Props {
  saved: Saved;
  onUpdate: (patch: Partial<Saved>) => void;
  onStart: (color: Color, elo: number) => void;
  onOpenGame: (id: string) => void;
  onSettings?: () => void;
}

const SIDES: { value: Saved['side']; label: string }[] = [
  { value: 'w', label: 'White' },
  { value: 'random', label: 'Random' },
  { value: 'b', label: 'Black' },
];

const OUTCOME_LABEL = { win: 'Won', loss: 'Lost', draw: 'Drew' } as const;

export function Setup({ saved, onUpdate, onStart, onOpenGame, onSettings }: Props) {
  const elo = saved.matchRating ? clampElo(saved.rating) : saved.opponent;
  const setElo = (next: number) => onUpdate({ opponent: clampElo(next), matchRating: false });
  const start = () => onStart(saved.side === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : saved.side, elo);

  return (
    <main className="screen setup">
      <div className="area-board">
        <Board fen={START_FEN} orientation={saved.side === 'b' ? 'b' : 'w'} />
      </div>
      <div className="panel">
        <RatingHeader rating={saved.rating} games={saved.games} onChange={(rating) => onUpdate({ rating })} onSettings={onSettings} />
        <StreakBadge streak={saved.streak} />

        <section className="opponent" aria-labelledby="opponent-heading">
          <div className="row">
            <h2 id="opponent-heading">Opponent</h2>
            <button
              type="button"
              className="chip"
              aria-pressed={saved.matchRating}
              onClick={() => onUpdate({ matchRating: !saved.matchRating, opponent: elo })}
            >
              Match my rating
            </button>
          </div>
          <div className="elo-row">
            <button
              type="button"
              className="round"
              aria-label="Lower by 50"
              disabled={elo <= MIN_ELO}
              onClick={() => setElo(elo - 50)}
            >
              <Icon name="minus" />
            </button>
            <div className="elo">
              <output className="elo-number">{elo}</output>
              <span>{levelName(elo)}</span>
            </div>
            <button
              type="button"
              className="round"
              aria-label="Raise by 50"
              disabled={elo >= MAX_ELO}
              onClick={() => setElo(elo + 50)}
            >
              <Icon name="plus" />
            </button>
          </div>
          <input
            type="range"
            min={MIN_ELO}
            max={MAX_ELO}
            step={50}
            value={elo}
            aria-label="Opponent rating"
            style={{ '--fill': `${((elo - MIN_ELO) / (MAX_ELO - MIN_ELO)) * 100}%` } as React.CSSProperties}
            onChange={(event) => setElo(Number(event.target.value))}
          />
          <div className="presets">
            {PRESETS.map((preset) => (
              <button
                key={preset.elo}
                type="button"
                aria-pressed={!saved.matchRating && elo === preset.elo}
                aria-label={`${preset.label}, ${preset.elo}`}
                onClick={() => setElo(preset.elo)}
              >
                {preset.elo}
              </button>
            ))}
          </div>
        </section>

        <div className="segmented sides" role="group" aria-label="Your side">
          {SIDES.map(({ value, label }) => (
            <button key={value} type="button" aria-pressed={saved.side === value} onClick={() => onUpdate({ side: value })}>
              <span className="side-icon">
                {value !== 'b' && <Piece color="w" type="k" />}
                {value !== 'w' && <Piece color="b" type="k" />}
              </span>
              {label}
            </button>
          ))}
        </div>

        <button type="button" className="primary start" onClick={start}>
          Play
          <span>10 min each</span>
        </button>

        {saved.games.length > 0 && (
          <section className="history" aria-labelledby="history-heading">
            <h2 id="history-heading">Recent games</h2>
            <ul>
              {saved.games.map((game) => (
                <li key={game.id}>
                  <button type="button" onClick={() => onOpenGame(game.id)}>
                    <span className={`side side-${game.color}`} />
                    <span className={`result ${game.outcome}`}>{OUTCOME_LABEL[game.outcome]}</span>
                    <span className="versus">vs {game.elo}</span>
                    <span className="when">
                      {new Date(game.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                    </span>
                    <span className={`delta ${game.outcome}`}>{signed(game.ratingAfter - game.ratingBefore)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}

interface RatingHeaderProps {
  rating: number;
  games: GameRecord[];
  onChange: (rating: number) => void;
  onSettings?: () => void;
}

function RatingHeader({ rating, games, onChange, onSettings }: RatingHeaderProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const submit = () => {
    const value = Math.round(Number(draft));
    if (draft && Number.isFinite(value)) onChange(Math.min(3000, Math.max(100, value)));
    setDraft(null);
  };
  const history = [...games.slice(0, 20).map((game) => game.ratingAfter)].reverse();
  if (games.length) history.unshift(games[Math.min(games.length, 20) - 1].ratingBefore);

  return (
    <header className="rating-header">
      <div>
        <h1>Your rating</h1>
        {draft === null ? (
          <div className="rating-value">
            <strong>{rating}</strong>
            <button type="button" className="text-button" onClick={() => setDraft(String(rating))}>
              Adjust
            </button>
          </div>
        ) : (
          <form
            className="rating-value"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <input
              autoFocus
              type="number"
              inputMode="numeric"
              min={100}
              max={3000}
              aria-label="Your rating"
              value={draft}
              onFocus={(event) => event.target.select()}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => event.key === 'Escape' && setDraft(null)}
            />
            <button type="submit" className="text-button">
              Save
            </button>
          </form>
        )}
      </div>
      {history.length > 2 && <Sparkline values={history} />}
      {onSettings && (
        <button type="button" className="round open-settings" aria-label="Settings" onClick={onSettings}>
          <Icon name="settings" />
        </button>
      )}
    </header>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const low = Math.min(...values);
  const range = Math.max(20, Math.max(...values) - low);
  const points = values.map((value, i) => [(i / (values.length - 1)) * 116 + 2, 38 - ((value - low) / range) * 34] as const);
  const [x, y] = points[points.length - 1];
  return (
    <svg className="sparkline" viewBox="0 0 124 42" role="img" aria-label={`Rating over the last ${values.length - 1} games`}>
      <polyline points={points.map((point) => point.join(',')).join(' ')} />
      <circle cx={x} cy={y} r="3" />
    </svg>
  );
}
