import type { PieceSymbol, Square } from 'chess.js';
import { type CSSProperties, type FocusEvent, type KeyboardEvent, memo, type PointerEvent, useEffect, useRef, useState } from 'react';
import { type BoardPiece, PIECE_NAME, piecesOf } from '../lib/chess.ts';
import type { KingMark } from '../lib/ending.ts';
import { feel } from '../lib/haptics.ts';
import type { Color } from '../lib/types.ts';
import { onSuspend, platform } from '../platform.ts';
import type { Arrow, Mark, Ring, Swing } from '../review/marks.ts';
import { EmblemIcon } from './EmblemIcon.tsx';
import { Piece } from './Piece.tsx';

export interface Destination {
  to: Square;
  capture: boolean;
  promotion: boolean;
}

interface Props {
  fen: string;
  orientation: Color;
  lastMove?: { from: Square; to: Square } | null;
  checkSquare?: Square | null;
  /** Legal moves by origin square. Leave out for a board that is only for viewing. */
  destinations?: Map<Square, Destination[]>;
  onMove?: (uci: string) => void;
  arrows?: Arrow[];
  marks?: Mark[];
  rings?: Ring[];
  swing?: Swing | null;
  /** The board waits for an answer. */
  awaiting?: boolean;
  /** Called when the board is touched while it takes no moves. */
  onTouch?: () => void;
  /** For a board under review: a move may be refused, and a drag ends when the position or layout changes. */
  reviewing?: boolean;
  /** The game ended on this position, so its last move slides more slowly. */
  final?: boolean;
  kings?: KingMark[];
}

interface TrackedPiece extends BoardPiece {
  id: number;
}

const FILES = 'abcdefgh';
const DRAG_THRESHOLD = 4;
const PROMOTIONS: PieceSymbol[] = ['q', 'n', 'r', 'b'];
const NONE: never[] = [];
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

let nextId = 1;

/** Carry piece identities from one position to the next so moved pieces slide. */
function track(previous: TrackedPiece[], fen: string): TrackedPiece[] {
  const available = new Set(previous);
  const next = piecesOf(fen).map((piece) => {
    const same = previous.find((old) => old.square === piece.square && old.type === piece.type && old.color === piece.color);
    if (same) available.delete(same);
    return { piece, match: same };
  });
  for (const entry of next) {
    if (entry.match) continue;
    let nearest: TrackedPiece | undefined;
    let distance = Infinity;
    for (const old of available) {
      if (old.color !== entry.piece.color || old.type !== entry.piece.type) continue;
      const d =
        Math.abs(old.square.charCodeAt(0) - entry.piece.square.charCodeAt(0)) +
        Math.abs(old.square.charCodeAt(1) - entry.piece.square.charCodeAt(1));
      if (d < distance) {
        nearest = old;
        distance = d;
      }
    }
    if (nearest) {
      available.delete(nearest);
      entry.match = nearest;
    }
  }
  // Stable order keeps React from moving DOM nodes, which would cancel transitions.
  return next
    .map(({ piece, match }) => (match?.square === piece.square ? match : { ...piece, id: match?.id ?? nextId++ }))
    .sort((a, b) => a.id - b.id);
}

function position(square: string, orientation: Color) {
  const file = FILES.indexOf(square[0]);
  const rank = Number(square[1]) - 1;
  return orientation === 'w' ? { x: file, y: 7 - rank } : { x: 7 - file, y: rank };
}

function squareAt(x: number, y: number, orientation: Color): Square {
  return (orientation === 'w' ? FILES[x] + (8 - y) : FILES[7 - x] + (y + 1)) as Square;
}

const place = (square: string, orientation: Color): CSSProperties => {
  const { x, y } = position(square, orientation);
  return { transform: `translate(${x * 100}%, ${y * 100}%)` };
};

interface Drag {
  pointer: number;
  square: Square;
  element: HTMLElement;
  startX: number;
  startY: number;
  moved: boolean;
  touch: boolean;
  wasSelected: boolean;
  rect: DOMRect;
}

export const Board = memo(function Board({
  fen,
  orientation,
  lastMove,
  checkSquare,
  destinations,
  onMove,
  arrows = NONE,
  marks = NONE,
  rings = NONE,
  swing = null,
  awaiting = false,
  onTouch,
  reviewing = false,
  final = false,
  kings = [],
}: Props) {
  const [tracked, setTracked] = useState(() => ({ fen, pieces: track([], fen) }));
  const [selected, setSelected] = useState<Square | null>(null);
  const [hover, setHover] = useState<Square | null>(null);
  const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null);
  const [dropped, setDropped] = useState<Square | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  // The square a keyboard is on, while the board has its focus.
  const [cursor, setCursor] = useState<Square | null>(null);
  const lastCursor = useRef<Square | null>(null);
  if (cursor) lastCursor.current = cursor;
  const shownFen = useRef(fen);
  shownFen.current = fen;

  let pieces = tracked.pieces;
  if (tracked.fen !== fen) {
    pieces = track(tracked.pieces, fen);
    setTracked({ fen, pieces });
    setPromotion(null);
    if (selected && (reviewing || !pieces.some((piece) => piece.square === selected))) setSelected(null);
  }

  if (!destinations && (selected || promotion)) {
    setSelected(null);
    setPromotion(null);
  }

  const targets = (selected && destinations?.get(selected)) || [];

  const settle = (active: Drag) => {
    active.element.classList.remove('dragging', 'touch');
    active.element.style.transform = place(active.square, orientation).transform as string;
  };

  // A position change mid-drag (game over, new game) must release the held piece.
  useEffect(() => {
    if (!destinations && drag.current) {
      settle(drag.current);
      drag.current = null;
      setHover(null);
    }
  });

  // Leaving the app mid-drag puts the piece back.
  useEffect(
    () =>
      onSuspend((away) => {
        if (!away || !drag.current) return;
        settle(drag.current);
        drag.current = null;
        setHover(null);
      }),
    [orientation],
  );

  useEffect(() => {
    if (!reviewing && !platform.native) return;
    const release = () => {
      if (!drag.current) return;
      const now = boardRef.current?.getBoundingClientRect();
      const { rect } = drag.current;
      if (now && Math.abs(now.width - rect.width) < 1 && Math.abs(now.left - rect.left) < 1 && Math.abs(now.top - rect.top) < 1) return;
      settle(drag.current);
      drag.current = null;
      setHover(null);
      if (reviewing) setSelected(null);
    };
    window.addEventListener('resize', release);
    return () => {
      window.removeEventListener('resize', release);
      if (drag.current) {
        settle(drag.current);
        drag.current = null;
        setHover(null);
      }
    };
  }, [reviewing, fen, orientation]);

  /** A refused move leaves the position as it was, so put a dragged piece back. */
  const submit = (uci: string) => {
    onMove?.(uci);
    if (!reviewing) return;
    requestAnimationFrame(() => {
      const held = boardRef.current?.querySelector<HTMLElement>(`[data-square="${uci.slice(0, 2)}"]`);
      if (held && shownFen.current === fen) {
        held.style.transform = place(uci.slice(0, 2), orientation).transform as string;
        setPromotion(null);
        setDropped(null);
      }
    });
  };

  const tryMove = (from: Square, to: Square, viaDrag: boolean): boolean => {
    const destination = destinations?.get(from)?.find((candidate) => candidate.to === to);
    if (!destination) return false;
    setSelected(null);
    setDropped(viaDrag ? to : null);
    if (destination.promotion) {
      setPromotion({ from, to });
      feel.putBack();
    } else submit(from + to);
    return true;
  };

  const locate = (event: PointerEvent, rect: DOMRect): Square | null => {
    const x = Math.floor(((event.clientX - rect.left) / rect.width) * 8);
    const y = Math.floor(((event.clientY - rect.top) / rect.height) * 8);
    return x < 0 || x > 7 || y < 0 || y > 7 ? null : squareAt(x, y, orientation);
  };

  const onPointerDown = (event: PointerEvent) => {
    if (platform.native) {
      setCursor(null);
      // A secondary click puts the chosen piece down.
      if (event.button === 2 && !drag.current) setSelected(null);
    }
    if (onTouch && !destinations && event.button === 0) return onTouch();
    if (!destinations || promotion || event.button !== 0 || drag.current) return;
    const rect = boardRef.current!.getBoundingClientRect();
    const square = locate(event, rect);
    if (!square) return;
    if (selected && selected !== square && tryMove(selected, square, false)) return;
    const element = boardRef.current!.querySelector<HTMLElement>(`[data-square="${square}"]`);
    if (!element || !destinations.has(square)) {
      setSelected(null);
      return;
    }
    boardRef.current!.setPointerCapture(event.pointerId);
    drag.current = {
      pointer: event.pointerId,
      square,
      element,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      // A Pencil's tip hides nothing, so the piece stays under it.
      touch: event.pointerType !== 'mouse' && !(platform.native && event.pointerType === 'pen'),
      wasSelected: selected === square,
      rect,
    };
    setSelected(square);
    if (selected !== square) feel.pickup();
  };

  const onPointerMove = (event: PointerEvent) => {
    const active = drag.current;
    if (!active) {
      // A trackpad, mouse or hovering Pencil shows where a chosen piece would land.
      if (platform.native && selected && event.pointerType !== 'touch') {
        const square = locate(event, boardRef.current!.getBoundingClientRect());
        if (square !== hover) setHover(square);
      }
      return;
    }
    if (platform.native && event.pointerId !== active.pointer) return;
    if (!active.moved) {
      if (Math.hypot(event.clientX - active.startX, event.clientY - active.startY) < DRAG_THRESHOLD) return;
      active.moved = true;
      if (active.wasSelected) feel.pickup();
      active.element.classList.add('dragging');
      if (active.touch) active.element.classList.add('touch');
    }
    const size = active.rect.width / 8;
    const x = event.clientX - active.rect.left - size / 2;
    const y = event.clientY - active.rect.top - size / 2;
    active.element.style.transform = `translate(${x}px, ${y}px)`;
    const square = locate(event, active.rect);
    if (square !== hover) setHover(square);
  };

  const onPointerUp = (event: PointerEvent) => {
    const active = drag.current;
    if (!active || (platform.native && event.pointerId !== active.pointer)) return;
    drag.current = null;
    setHover(null);
    if (!active.moved) {
      if (active.wasSelected) setSelected(null);
      return;
    }
    const square = event.type === 'pointerup' ? locate(event, active.rect) : null;
    if (square && tryMove(active.square, square, true)) {
      active.element.classList.remove('dragging', 'touch');
      active.element.style.transform = place(square, orientation).transform as string;
      return;
    }
    settle(active);
    if (event.type === 'pointerup') feel.putBack();
  };

  // M moves the keyboard onto the board, where it stays while the opponent thinks.
  const playable = platform.native && destinations !== undefined;
  const home = () => lastCursor.current ?? squareAt(4, 6, orientation);
  useEffect(() => {
    if (!playable) return;
    const enter = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'm' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.target instanceof HTMLInputElement) return;
      event.preventDefault();
      boardRef.current?.focus({ preventScroll: true });
      setCursor((at) => at ?? home());
    };
    window.addEventListener('keydown', enter);
    return () => window.removeEventListener('keydown', enter);
  }, [playable, orientation]);

  const leave = () => {
    setCursor(null);
    boardRef.current?.blur();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!cursor || final || event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const step = ARROWS[key];
    const press = key === 'Enter' || key === ' ';
    if (!destinations) {
      // Waiting for a reply, or for the lesson to go on: only a game keeps the keys.
      if (reviewing) return;
      if (key === 'Escape' || key === 'm') leave();
      else if (!step && !press) return;
    } else if (promotion) {
      const type = key === 'Enter' ? 'q' : PROMOTIONS.find((piece) => piece === key);
      if (type) submit(promotion.from + promotion.to + type);
      else if (key === 'Escape') cancelPromotion();
      else if (!step) return;
    } else if (step) {
      const { x, y } = position(cursor, orientation);
      const clamp = (n: number) => Math.max(0, Math.min(7, n));
      setCursor(squareAt(clamp(x + step[0]), clamp(y + step[1]), orientation));
    } else if (press) {
      if (!event.repeat && !(selected && selected !== cursor && tryMove(selected, cursor, false))) {
        setSelected(selected !== cursor && destinations.has(cursor) ? cursor : null);
      }
    } else if (key === 'Escape' && selected) setSelected(null);
    else if (key === 'Escape' || key === 'm') leave();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const keyboard = platform.native
    ? {
        tabIndex: playable || cursor ? 0 : undefined,
        onKeyDown,
        onFocus: (event: FocusEvent<HTMLDivElement>) => {
          if (event.target === event.currentTarget && event.currentTarget.matches(':focus-visible')) setCursor((at) => at ?? home());
        },
        onBlur: () => setCursor(null),
      }
    : {};
  const pointer = platform.native
    ? {
        onPointerLeave: () => !drag.current && setHover(null),
        onLostPointerCapture: onPointerUp,
      }
    : {};
  const aiming = platform.native && hover !== null && targets.some(({ to }) => to === hover);

  const cancelPromotion = () => {
    setPromotion(null);
    setDropped(null);
  };

  const lastSquares = lastMove ? [lastMove.from, lastMove.to] : [];

  return (
    <div
      ref={boardRef}
      className={`board${destinations ? ' interactive' : ''}${final ? ' final' : ''}${onTouch ? ' touchable' : ''}${aiming ? ' aiming' : ''}`}
      {...keyboard}
      {...pointer}
      role="img"
      aria-label={`Chess board, ${orientation === 'w' ? 'White' : 'Black'} at the bottom`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {lastSquares.map((square) => (
        <div key={square} className="square last" style={place(square, orientation)} />
      ))}
      {selected && <div className="square selected" style={place(selected, orientation)} />}
      {checkSquare && <div className="square check" style={place(checkSquare, orientation)} />}
      {kings.map(({ square, tone }) => (
        <div key={square} className={`square king-ring ${tone}`} style={place(square, orientation)} />
      ))}
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <div key={i} className="coordinates">
          <span className={`rank ${i % 2 ? 'on-green' : 'on-cream'}`} style={{ top: `${i * 12.5}%` }}>
            {orientation === 'w' ? 8 - i : i + 1}
          </span>
          <span className={`file ${i % 2 ? 'on-cream' : 'on-green'}`} style={{ left: `${i * 12.5}%` }}>
            {FILES[orientation === 'w' ? i : 7 - i]}
          </span>
        </div>
      ))}
      {hover && targets.some(({ to }) => to === hover) && <div className="square hover" style={place(hover, orientation)} />}
      {arrows.some(({ made }) => made) && <Arrows arrows={arrows.filter(({ made }) => made)} orientation={orientation} />}
      {pieces.map((piece) => {
        const square = promotion?.from === piece.square ? promotion.to : piece.square;
        const hidden = promotion?.to === piece.square;
        return (
          <div
            key={piece.id}
            data-square={piece.square}
            data-piece={piece.color + piece.type}
            className={`piece${destinations?.has(piece.square) ? ' movable' : ''}${square === dropped ? ' instant' : ''}`}
            style={hidden ? { ...place(square, orientation), opacity: 0 } : place(square, orientation)}
          >
            <Piece color={piece.color} type={piece.type} />
          </div>
        );
      })}
      {targets.map(({ to, capture }) => (
        <div key={to} className={`square ${capture ? 'target-capture' : 'target'}`} style={place(to, orientation)} />
      ))}
      {rings.map(({ square, tone }) => (
        <div key={square} className={`square ring ${tone}`} data-ring={`${tone}:${square}`} style={place(square, orientation)} />
      ))}
      {arrows.some(({ made }) => !made) && <Arrows arrows={arrows.filter(({ made }) => !made)} orientation={orientation} />}
      {marks.map((mark, index) => {
        const twice = marks.findIndex(({ square }) => square === mark.square) < index;
        const left = twice || entersFromTopRight(mark.square, arrows, orientation);
        return (
          <div key={mark.square + mark.text} className="square mark-holder" style={place(mark.square, orientation)}>
            <span className={`mark ${mark.tone}${left ? ' left' : ''}`} data-mark={`${mark.tone}:${mark.square}`}>
              {mark.text}
            </span>
          </div>
        );
      })}
      {swing && (
        <div key={`${swing.square}${fen}`} className="square mark-holder" style={place(swing.square, orientation)}>
          <span className={`swing${swing.points > 0 ? ' gain' : ''}`}>
            {swing.points > 0 ? '+' : '−'}
            {Math.abs(swing.points)}
          </span>
        </div>
      )}
      {cursor && !final && (playable || !reviewing) && <div className="square cursor" data-cursor={cursor} style={place(cursor, orientation)} />}
      {awaiting && <div className="awaiting" />}
      {kings.map(({ square, tone, emblem }) => (
        <div key={square} className="square mark-holder" style={place(square, orientation)}>
          <span className={`mark king-badge ${tone}`} data-emblem={emblem}>
            <EmblemIcon emblem={emblem} />
          </span>
        </div>
      ))}
      {promotion && (
        <PromotionPicker
          square={promotion.to}
          orientation={orientation}
          onPick={(type) => submit(promotion.from + promotion.to + type)}
          onCancel={cancelPromotion}
        />
      )}
    </div>
  );
});

/** Whether an arrow comes into this square through its top right corner, where a mark would sit. */
function entersFromTopRight(square: Square, arrows: Arrow[], orientation: Color): boolean {
  const b = position(square, orientation);
  return arrows.some(({ from, to, made }) => {
    if (made || to !== square) return false;
    const a = position(from, orientation);
    return a.x > b.x && a.y < b.y;
  });
}

function Arrows({ arrows, orientation }: { arrows: Arrow[]; orientation: Color }) {
  return (
    <svg className={`arrows${arrows[0].made ? ' made' : ''}`} viewBox="0 0 8 8" aria-hidden="true">
      {arrows.map(({ from, to, tone, made, style }) => {
        const a = position(from, orientation);
        const b = position(to, orientation);
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        // A made move leaves its origin empty and its head must show beside the piece.
        const thin = style === 'threat';
        const tail = made ? 0 : 0.32;
        const tip = length - (made ? 0.34 : thin ? 0.3 : 0.08);
        const neck = tip - (thin ? 0.27 : 0.36);
        const wing = thin ? 0.18 : 0.25;
        const half = thin ? 0.055 : 0.085;
        return (
          <path
            key={`${from}${to}${tone}${style ?? ''}`}
            className={`arrow ${tone}${style ? ` ${style}` : ''}`}
            data-arrow={`${tone}:${from}${to}`}
            data-style={style ?? (made ? 'made' : 'next')}
            transform={`translate(${a.x + 0.5} ${a.y + 0.5}) rotate(${angle})`}
            d={`M${tail} ${-half}H${neck}V${-wing}L${tip} 0L${neck} ${wing}V${half}H${tail}A${half} ${half} 0 0 1 ${tail} ${-half}Z`}
          />
        );
      })}
    </svg>
  );
}

interface PickerProps {
  square: Square;
  orientation: Color;
  onPick: (type: PieceSymbol) => void;
  onCancel: () => void;
}

function PromotionPicker({ square, orientation, onPick, onCancel }: PickerProps) {
  const { x, y } = position(square, orientation);
  const color: Color = square[1] === '8' ? 'w' : 'b';
  return (
    <div
      className="promotion"
      role="dialog"
      aria-label="Choose a promotion piece"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <button type="button" className="promotion-backdrop" aria-label="Cancel promotion" onClick={onCancel} />
      <div className="promotion-choices" style={{ left: `${x * 12.5}%`, ...(y === 0 ? { top: 0 } : { bottom: 0 }) }}>
        {(y === 0 ? PROMOTIONS : [...PROMOTIONS].reverse()).map((type) => (
          <button key={type} type="button" aria-label={`Promote to ${PIECE_NAME[type]}`} onClick={() => onPick(type)}>
            <Piece color={color} type={type} />
          </button>
        ))}
      </div>
    </div>
  );
}
