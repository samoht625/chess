import { useCallback, useEffect, useRef, useState } from 'react';
import { Game } from './components/Game.tsx';
import { Review } from './components/Review.tsx';
import { Setup } from './components/Setup.tsx';
import { createEngine } from './engine/browser.ts';
import { updateRating } from './lib/rating.ts';
import { setSoundEnabled, unlockSound } from './lib/sound.ts';
import { load, type Saved, save } from './lib/storage.ts';
import { extendStreak } from './lib/streak.ts';
import type { ActiveGame, Color, EndReason, GameRecord, Outcome, Review as ReviewData } from './lib/types.ts';
import { newGame } from './useGame.ts';

type Screen = { kind: 'setup' } | { kind: 'game'; initial: ActiveGame } | { kind: 'review'; id: string };

// Created at module load so Stockfish is compiled and ready before the first game.
const engine = createEngine();

export function App() {
  const [saved, setSaved] = useState<Saved>(load);
  const [screen, setScreen] = useState<Screen>(() =>
    saved.active ? { kind: 'game', initial: saved.active } : { kind: 'setup' },
  );
  const latest = useRef(saved);

  const update = useCallback((patch: Partial<Saved>) => {
    latest.current = { ...latest.current, ...patch };
    save(latest.current);
    setSaved(latest.current);
  }, []);

  useEffect(() => setSoundEnabled(saved.sound), [saved.sound]);

  useEffect(() => {
    // iOS suspends audio in the background, so unlock on every gesture, not only the first.
    window.addEventListener('pointerdown', unlockSound);
    window.addEventListener('keydown', unlockSound);
    return () => {
      window.removeEventListener('pointerdown', unlockSound);
      window.removeEventListener('keydown', unlockSound);
    };
  }, []);

  const start = useCallback(
    (color: Color, elo: number) => {
      const game = newGame(color, elo);
      engine.newGame();
      update({ active: game });
      setScreen({ kind: 'game', initial: game });
    },
    [update],
  );

  const finish = useCallback(
    (game: ActiveGame, outcome: Outcome, reason: EndReason) => {
      const { rating, games, streak } = latest.current;
      const now = Date.now();
      const record: GameRecord = {
        id: game.id,
        date: now,
        color: game.color,
        elo: game.elo,
        moves: game.moves,
        outcome,
        reason,
        ratingBefore: rating,
        ratingAfter: updateRating(rating, game.elo, outcome),
      };
      update({
        rating: record.ratingAfter,
        games: [record, ...games],
        streak: extendStreak(streak, now),
        active: null,
      });
      setScreen({ kind: 'review', id: record.id });
    },
    [update],
  );

  const reviewed = useCallback(
    (id: string, review: ReviewData) =>
      update({ games: latest.current.games.map((game) => (game.id === id ? { ...game, review } : game)) }),
    [update],
  );

  const onChange = useCallback((game: ActiveGame) => update({ active: game }), [update]);
  const onSound = useCallback((sound: boolean) => update({ sound }), [update]);
  const toSetup = useCallback(() => setScreen({ kind: 'setup' }), []);

  if (screen.kind === 'game') {
    return (
      <Game
        key={screen.initial.id}
        initial={screen.initial}
        engine={engine}
        rating={saved.rating}
        sound={saved.sound}
        onSound={onSound}
        onChange={onChange}
        onFinish={finish}
      />
    );
  }
  const record = screen.kind === 'review' ? saved.games.find((game) => game.id === screen.id) : undefined;
  if (record) {
    return (
      <Review
        key={record.id}
        record={record}
        streak={saved.streak}
        engine={engine}
        onReviewed={reviewed}
        onRematch={() => start(record.color === 'w' ? 'b' : 'w', record.elo)}
        onExit={toSetup}
      />
    );
  }
  return <Setup saved={saved} onUpdate={update} onStart={start} onOpenGame={(id) => setScreen({ kind: 'review', id })} />;
}
