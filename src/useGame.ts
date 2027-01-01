import { Chess, type Square } from 'chess.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Destination } from './components/Board.tsx';
import { acceptsDraw, offersDraw, resigns, thinkTime, type DrawState } from './engine/conduct.ts';
import type { Engine } from './engine/engine.ts';
import { bookMove } from './engine/openings.ts';
import { chooseMove, newMind, type OpponentMove } from './engine/opponent.ts';
import { opponentSeed, personaFor } from './engine/persona.ts';
import { canMate, captured, other, parseUci, piecesOf, toUci, VALUE } from './lib/chess.ts';
import type { Ending } from './lib/ending.ts';
import { feel } from './lib/haptics.ts';
import { play, soundFor } from './lib/sound.ts';
import type { ActiveGame, Color, EndReason, Outcome } from './lib/types.ts';
import { isSuspended, onSuspend, whenActive } from './platform.ts';

export const GAME_MS = 10 * 60 * 1000;
const LOW_TIME_MS = 30_000;
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export type DrawOffer = 'idle' | 'considering' | 'declined' | 'offered';

export const newGame = (color: Color, elo: number, opponent?: string): ActiveGame => ({
  id: `${Date.now()}`,
  color,
  elo,
  opponent: opponent ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  moves: [],
  clocks: { w: GAME_MS, b: GAME_MS },
});

interface Options {
  initial: ActiveGame;
  engine: Engine;
  onChange: (game: ActiveGame) => void;
  onFinish: (game: ActiveGame, outcome: Outcome, reason: EndReason) => void;
}

export function useGame({ initial, engine, onChange, onFinish }: Options) {
  const chess = useMemo(() => {
    const board = new Chess();
    for (const move of initial.moves) board.move(parseUci(move.uci));
    return board;
  }, [initial]);
  const [game, setGame] = useState(initial);
  const [turnStart, setTurnStart] = useState(() => Date.now());
  const [drawOffer, setDrawOffer] = useState<DrawOffer>('idle');
  const [ending, setEnding] = useState<Ending | null>(null);
  const over = useRef(false);
  const mind = useMemo(() => newMind(personaFor(initial.elo, opponentSeed(initial))), [initial]);
  const inBook = useRef(initial.moves.length === 0);
  const offeredDraw = useRef(false);
  const latest = useRef({ game, turnStart, onChange, onFinish });
  // While the app is away the clock stands still at the moment it left.
  const pausedAt = useRef<number | null>(isSuspended() ? turnStart : null);
  const [paused, setPaused] = useState(isSuspended);
  const clockNow = () => pausedAt.current ?? Date.now();
  latest.current = { game, turnStart, onChange, onFinish };

  const turn: Color = game.moves.length % 2 ? 'b' : 'w';
  const userTurn = turn === game.color;

  const finish = useCallback((final: ActiveGame, outcome: Outcome, reason: EndReason) => {
    if (over.current) return;
    over.current = true;
    // Keep the final clocks on screen.
    setGame(final);
    setEnding({ outcome, reason });
    latest.current.onFinish(final, outcome, reason);
  }, []);

  /** The clock time left for the side to move, right now. */
  const remaining = useCallback(() => {
    const { game: current, turnStart: since } = latest.current;
    const side: Color = current.moves.length % 2 ? 'b' : 'w';
    return current.clocks[side] - (clockNow() - since);
  }, []);

  /** The game as it stands, with the running clock stopped. */
  const stopped = useCallback((): ActiveGame => {
    const { game: current } = latest.current;
    const side: Color = current.moves.length % 2 ? 'b' : 'w';
    return { ...current, clocks: { ...current.clocks, [side]: Math.max(0, remaining()) } };
  }, [remaining]);

  const flag = useCallback(() => {
    const { game: current } = latest.current;
    const loser: Color = current.moves.length % 2 ? 'b' : 'w';
    const final = { ...current, clocks: { ...current.clocks, [loser]: 0 } };
    if (!canMate(chess.fen(), other(loser))) finish(final, 'draw', 'insufficient material');
    else finish(final, loser === current.color ? 'loss' : 'win', 'timeout');
  }, [chess, finish]);

  const commit = useCallback(
    (uci: string) => {
      if (over.current) return;
      const left = remaining();
      if (left <= 0) return flag();
      const { game: current } = latest.current;
      const side = chess.turn();
      const move = chess.move(parseUci(uci));
      const clock = Math.round(left);
      const next: ActiveGame = {
        ...current,
        moves: [
          ...current.moves,
          { san: move.san, uci: toUci(move), fen: chess.fen(), clock, spent: Math.round(current.clocks[side] - left) },
        ],
        clocks: { ...current.clocks, [side]: clock },
      };
      const began = clockNow();
      latest.current = { ...latest.current, game: next, turnStart: began };
      setGame(next);
      setTurnStart(began);
      setDrawOffer('idle');
      play(soundFor(move.san));
      feel.move(move.san, side === current.color);
      latest.current.onChange(next);

      if (chess.isCheckmate()) finish(next, side === current.color ? 'win' : 'loss', 'checkmate');
      else if (chess.isStalemate()) finish(next, 'draw', 'stalemate');
      else if (chess.isInsufficientMaterial()) finish(next, 'draw', 'insufficient material');
      else if (chess.isThreefoldRepetition()) finish(next, 'draw', 'repetition');
      else if (chess.isDrawByFiftyMoves()) finish(next, 'draw', 'fifty-move rule');
    },
    [chess, finish, flag, remaining],
  );

  const drawState = useCallback((): DrawState | null => {
    const score = mind.scores.at(-1);
    if (score === undefined) return null;
    const { game: current } = latest.current;
    const side = other(current.color);
    const material = piecesOf(chess.fen()).reduce((sum, piece) => sum + (piece.type === 'p' ? 0 : VALUE[piece.type]), 0);
    const userToMove = current.moves.length % 2 === (current.color === 'w' ? 0 : 1);
    return {
      persona: mind.persona,
      score,
      ply: current.moves.length,
      material,
      clockMs: userToMove ? current.clocks[side] : remaining(),
      rivalClockMs: userToMove ? remaining() : current.clocks[current.color],
    };
  }, [chess, mind, remaining]);

  useEffect(() => {
    if (userTurn || ending) return;
    let cancelled = false;
    let searching = false;
    const started = Date.now();
    const think = async () => {
      const { moves, elo, color, clocks } = latest.current.game;
      const last = moves[moves.length - 1];
      const { persona } = mind;
      const book = bookMove(
        moves.map((move) => move.san),
        elo,
        Math.random,
        persona,
      );
      let uci = book ? toUci(new Chess(chess.fen()).move(book)) : null;
      let choice: OpponentMove | null = null;
      const before = mind.scores.at(-1) ?? null;
      const expected = mind.expected && last ? mind.expected === last.uci : null;
      if (!uci) {
        searching = true;
        const draft = { ...mind, scores: [...mind.scores] };
        choice = await chooseMove(
          engine,
          moves.map((move) => move.uci),
          elo,
          remaining(),
          Math.random,
          draft,
        );
        searching = false;
        if (cancelled) return;
        Object.assign(mind, draft);
        uci = choice?.uci ?? chess.moves({ verbose: true }).map(toUci)[0];
        if (choice && resigns(persona, mind.scores, captured(chess.fen(), other(color)).lead, moves.length, remaining(), clocks[color])) {
          await delay(Math.min(remaining() / 4, 1200 + Math.random() * 1500));
          await whenActive();
          if (!cancelled) finish(stopped(), 'win', 'resignation');
          return;
        }
      }
      const rival = moves.filter((_, i) => i % 2 === (color === 'w' ? 0 : 1)).slice(-5);
      const beat = thinkTime({
        persona,
        ply: moves.length,
        book: Boolean(book),
        leftBook: inBook.current && !book,
        choice,
        before,
        expected,
        clockMs: remaining(),
        rivalPace: rival.length >= 3 ? rival.reduce((sum, move) => sum + move.spent, 0) / rival.length : null,
      });
      inBook.current = Boolean(book);
      await delay(Math.max(0, beat - (Date.now() - started)));
      await whenActive();
      if (cancelled) return;
      const state = choice && !offeredDraw.current ? drawState() : null;
      const offer = state !== null && offersDraw(state, mind.scores);
      commit(uci);
      if (offer && !over.current) {
        offeredDraw.current = true;
        setDrawOffer('offered');
      }
    };
    think().catch((error) => {
      console.error('Opponent failed to move', error);
      // Any legal move beats leaving the game stuck with the clock running.
      void whenActive().then(() => {
        if (!cancelled) commit(toUci(chess.moves({ verbose: true })[0]));
      });
    });
    return () => {
      cancelled = true;
      // The engine may already be analysing the finished game.
      if (searching) engine.stop();
    };
  }, [userTurn, ending, game.id, engine, chess, commit, remaining, mind, drawState, finish, stopped]);

  useEffect(() => {
    if (ending || paused) return;
    const check = () => {
      if (!over.current && pausedAt.current === null && remaining() <= 0) flag();
    };
    const flagTimer = setTimeout(check, Math.max(0, remaining()) + 5);
    const warn = () => {
      play('low-time');
      feel.lowTime();
    };
    const warning = userTurn && remaining() > LOW_TIME_MS ? setTimeout(warn, remaining() - LOW_TIME_MS) : 0;
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(flagTimer);
      clearTimeout(warning);
      document.removeEventListener('visibilitychange', check);
    };
  }, [turnStart, userTurn, ending, paused, flag, remaining]);

  // Leaving the app stops the clock and saves it; coming back carries on from there.
  useEffect(
    () =>
      onSuspend((away) => {
        if (over.current) return;
        const { game: current, turnStart: since } = latest.current;
        const side: Color = current.moves.length % 2 ? 'b' : 'w';
        if (away) {
          pausedAt.current = Date.now();
          latest.current.onChange({ ...current, clocks: { ...current.clocks, [side]: Math.max(1000, remaining()) } });
        } else if (pausedAt.current !== null) {
          const resumed = since + (Date.now() - pausedAt.current);
          pausedAt.current = null;
          latest.current.turnStart = resumed;
          setTurnStart(resumed);
        }
        setPaused(away);
      }),
    [remaining],
  );

  // Save the running clock too, in case iOS drops the tab.
  useEffect(() => {
    const persist = () => {
      if (over.current || document.visibilityState !== 'hidden') return;
      const { game: current } = latest.current;
      const side: Color = current.moves.length % 2 ? 'b' : 'w';
      latest.current.onChange({ ...current, clocks: { ...current.clocks, [side]: Math.max(1000, remaining()) } });
    };
    document.addEventListener('visibilitychange', persist);
    return () => document.removeEventListener('visibilitychange', persist);
  }, [remaining]);

  const destinations = useMemo(() => {
    const map = new Map<Square, Destination[]>();
    if (!userTurn || ending) return map;
    for (const move of chess.moves({ verbose: true })) {
      const list = map.get(move.from) ?? [];
      if (!list.some(({ to }) => to === move.to)) {
        list.push({ to: move.to, capture: Boolean(move.captured), promotion: Boolean(move.promotion) });
      }
      map.set(move.from, list);
    }
    return map;
    // `game.moves` is what changes the position inside the mutable chess instance.
  }, [chess, userTurn, ending, game.moves]);

  const resign = useCallback(() => finish(stopped(), 'loss', 'resignation'), [finish, stopped]);

  const drawTimer = useRef(0);
  useEffect(() => () => clearTimeout(drawTimer.current), []);

  const offerDraw = useCallback(() => {
    if (drawOffer === 'offered') return finish(stopped(), 'draw', 'agreement');
    const plies = latest.current.game.moves.length;
    setDrawOffer('considering');
    drawTimer.current = window.setTimeout(
      async () => {
        await whenActive();
        if (over.current || latest.current.game.moves.length !== plies) return;
        const state = drawState();
        if (state && acceptsDraw(state)) finish(stopped(), 'draw', 'agreement');
        else setDrawOffer('declined');
      },
      900 + Math.random() * 1400,
    );
  }, [drawOffer, drawState, finish, stopped]);

  return {
    game,
    ending,
    turn,
    userTurn,
    turnStart,
    pausedAt: paused ? pausedAt.current : null,
    destinations,
    commit,
    resign,
    offerDraw,
    drawOffer,
    persona: mind.persona,
  };
}
