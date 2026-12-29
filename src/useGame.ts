import { Chess, type Square } from 'chess.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Destination } from './components/Board.tsx';
import type { Engine } from './engine/engine.ts';
import { bookMove } from './engine/openings.ts';
import { chooseMove } from './engine/opponent.ts';
import { canMate, other, parseUci, toUci } from './lib/chess.ts';
import type { Ending } from './lib/ending.ts';
import { play, soundFor } from './lib/sound.ts';
import type { ActiveGame, Color, EndReason, Outcome } from './lib/types.ts';

export const GAME_MS = 10 * 60 * 1000;
const LOW_TIME_MS = 30_000;
const DRAW_MIN_PLIES = 40;

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const newGame = (color: Color, elo: number): ActiveGame => ({
  id: `${Date.now()}`,
  color,
  elo,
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
  const [drawOffer, setDrawOffer] = useState<'idle' | 'declined'>('idle');
  const [ending, setEnding] = useState<Ending | null>(null);
  const over = useRef(false);
  const opponentScore = useRef<number | null>(null);
  const latest = useRef({ game, turnStart, onChange, onFinish });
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
    return current.clocks[side] - (Date.now() - since);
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
      setGame(next);
      setTurnStart(Date.now());
      setDrawOffer('idle');
      play(soundFor(move.san));
      latest.current.onChange(next);

      if (chess.isCheckmate()) finish(next, side === current.color ? 'win' : 'loss', 'checkmate');
      else if (chess.isStalemate()) finish(next, 'draw', 'stalemate');
      else if (chess.isInsufficientMaterial()) finish(next, 'draw', 'insufficient material');
      else if (chess.isThreefoldRepetition()) finish(next, 'draw', 'repetition');
      else if (chess.isDrawByFiftyMoves()) finish(next, 'draw', 'fifty-move rule');
    },
    [chess, finish, flag, remaining],
  );

  useEffect(() => {
    if (userTurn || ending) return;
    let cancelled = false;
    let searching = false;
    const started = Date.now();
    const think = async () => {
      const { moves, elo } = latest.current.game;
      const last = moves[moves.length - 1];
      const book = bookMove(
        moves.map((move) => move.san),
        elo,
      );
      let uci = book ? toUci(new Chess(chess.fen()).move(book)) : null;
      if (!uci) {
        searching = true;
        const choice = await chooseMove(
          engine,
          moves.map((move) => move.uci),
          elo,
          remaining(),
        );
        searching = false;
        if (cancelled) return;
        opponentScore.current = choice?.score ?? null;
        uci = choice?.uci ?? chess.moves({ verbose: true }).map(toUci)[0];
      }
      // A beat before replying reads as a move being made; recaptures and book come quicker.
      const beat = book || last?.san.includes('x') ? 260 + Math.random() * 180 : 380 + Math.random() * 420;
      await delay(Math.max(0, beat - (Date.now() - started)));
      if (!cancelled) commit(uci);
    };
    think().catch((error) => {
      console.error('Opponent failed to move', error);
      // Any legal move beats leaving the game stuck with the clock running.
      if (!cancelled) commit(toUci(chess.moves({ verbose: true })[0]));
    });
    return () => {
      cancelled = true;
      // The engine may already be analysing the finished game.
      if (searching) engine.stop();
    };
  }, [userTurn, ending, game.id, engine, chess, commit, remaining]);

  useEffect(() => {
    if (ending) return;
    const check = () => {
      if (!over.current && remaining() <= 0) flag();
    };
    const flagTimer = setTimeout(check, Math.max(0, remaining()) + 5);
    const warning = userTurn && remaining() > LOW_TIME_MS ? setTimeout(() => play('low-time'), remaining() - LOW_TIME_MS) : 0;
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(flagTimer);
      clearTimeout(warning);
      document.removeEventListener('visibilitychange', check);
    };
  }, [turnStart, userTurn, ending, flag, remaining]);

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

  const offerDraw = useCallback(() => {
    const { game: current } = latest.current;
    const score = opponentScore.current;
    if (current.moves.length >= DRAW_MIN_PLIES && score !== null && score <= 10) finish(stopped(), 'draw', 'agreement');
    else setDrawOffer('declined');
  }, [finish, stopped]);

  return { game, ending, turn, userTurn, turnStart, destinations, commit, resign, offerDraw, drawOffer };
}
