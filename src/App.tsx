import { useCallback, useEffect, useRef, useState } from 'react';
import { Game } from './components/Game.tsx';
import { Review } from './components/Review.tsx';
import { Settings } from './components/Settings.tsx';
import { Setup } from './components/Setup.tsx';
import { createEngine } from './engine/browser.ts';
import { opponentSeed } from './engine/persona.ts';
import { other } from './lib/chess.ts';
import { updateRating } from './lib/rating.ts';
import { setSoundEnabled, unlockSound } from './lib/sound.ts';
import { load, type Saved, save } from './lib/storage.ts';
import { extendStreak } from './lib/streak.ts';
import type { ActiveGame, Color, EndReason, GameRecord, Outcome, Review as ReviewData } from './lib/types.ts';
import { platform } from './platform.ts';
import { useAnalysis } from './useAnalysis.ts';
import { newGame } from './useGame.ts';

type Screen =
  | { kind: 'setup' }
  | { kind: 'game'; initial: ActiveGame; finished?: { streakExtended: boolean } }
  | { kind: 'review'; id: string };

// Created at module load so Stockfish is compiled and ready before the first game.
const engine = createEngine();

export function App() {
  const [saved, setSaved] = useState<Saved>(load);
  const [screen, setScreen] = useState<Screen>(() =>
    saved.active ? { kind: 'game', initial: saved.active } : { kind: 'setup' },
  );
  const [settings, setSettings] = useState(false);
  const latest = useRef(saved);

  const update = useCallback((patch: Partial<Saved>) => {
    latest.current = { ...latest.current, ...patch };
    save(latest.current);
    setSaved(latest.current);
  }, []);

  useEffect(() => setSoundEnabled(saved.sound), [saved.sound]);
  useEffect(() => platform.hapticsOn(saved.haptics), [saved.haptics]);

  const playing = screen.kind === 'game' && !screen.finished;
  useEffect(() => platform.inMatch(playing), [playing]);

  useEffect(() => {
    // iOS suspends audio in the background, so unlock on every gesture, not only the first.
    window.addEventListener('pointerdown', unlockSound);
    window.addEventListener('keydown', unlockSound);
    // WebKit counts only the end of a touch as a gesture.
    if (platform.native) window.addEventListener('touchend', unlockSound);
    return () => {
      window.removeEventListener('touchend', unlockSound);
      window.removeEventListener('pointerdown', unlockSound);
      window.removeEventListener('keydown', unlockSound);
    };
  }, []);

  const changeGame = useCallback(
    (id: string, change: (game: GameRecord) => GameRecord) =>
      update({ games: latest.current.games.map((game) => (game.id === id ? change(game) : game)) }),
    [update],
  );
  const reviewed = useCallback((id: string, review: ReviewData) => changeGame(id, (game) => ({ ...game, review })), [changeGame]);

  const { analysis, analyze, cancel } = useAnalysis(engine, reviewed);

  const start = useCallback(
    (color: Color, elo: number, opponent?: string) => {
      const game = newGame(color, elo, opponent);
      cancel();
      engine.newGame();
      update({ active: game });
      setScreen({ kind: 'game', initial: game });
    },
    [update, cancel],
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
        opponent: opponentSeed(game),
        moves: game.moves,
        outcome,
        reason,
        ratingBefore: rating,
        ratingAfter: updateRating(rating, game.elo, outcome),
      };
      const extended = extendStreak(streak, now);
      // A game that ends takes the settings with it.
      setSettings(false);
      update({
        rating: record.ratingAfter,
        games: [record, ...games],
        streak: extended,
        active: null,
      });
      setScreen((current) =>
        current.kind === 'game' ? { ...current, finished: { streakExtended: extended !== streak } } : current,
      );
      analyze(record);
    },
    [update, analyze],
  );

  const onChange = useCallback((game: ActiveGame) => update({ active: game }), [update]);
  const onSound = useCallback((sound: boolean) => update({ sound }), [update]);
  const toSetup = useCallback(() => setScreen({ kind: 'setup' }), []);

  const rematch = (record: GameRecord) => start(other(record.color), record.elo, record.opponent);

  const openSettings = platform.native ? () => setSettings(true) : undefined;
  const sheet = settings && <Settings sound={saved.sound} haptics={saved.haptics} onChange={update} onClose={() => setSettings(false)} />;

  if (screen.kind === 'game') {
    const { initial, finished } = screen;
    const record = finished && saved.games.find((game) => game.id === initial.id);
    return (
      <>
        <Game
          key={initial.id}
          initial={initial}
          engine={engine}
          rating={saved.rating}
          sound={saved.sound}
          onSound={onSound}
          onSettings={openSettings}
          onChange={onChange}
          onFinish={finish}
          result={
            record
              ? {
                  record,
                  streak: saved.streak,
                  streakExtended: finished.streakExtended,
                  analysis: analysis?.id === record.id ? analysis : null,
                }
              : null
          }
          onReview={() => setScreen({ kind: 'review', id: initial.id })}
          onRematch={() => record && rematch(record)}
          onNewGame={toSetup}
        />
        {sheet}
      </>
    );
  }
  const record = screen.kind === 'review' ? saved.games.find((game) => game.id === screen.id) : undefined;
  if (record) {
    return (
      <Review
        key={record.id}
        record={record}
        games={saved.games}
        engine={engine}
        streak={saved.streak}
        analysis={analysis?.id === record.id ? analysis : null}
        onAnalyze={analyze}
        onSave={changeGame}
        onRematch={() => rematch(record)}
        onExit={toSetup}
      />
    );
  }
  const openGame = (id: string) => {
    // Reviewing a game that is already analysed needs the engine to itself.
    if (latest.current.games.find((game) => game.id === id)?.review) cancel();
    setScreen({ kind: 'review', id });
  };
  return (
    <>
      <Setup saved={saved} onUpdate={update} onStart={start} onOpenGame={openGame} onSettings={openSettings} />
      {sheet}
    </>
  );
}
