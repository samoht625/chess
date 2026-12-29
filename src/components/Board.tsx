import type { PieceSymbol, Square } from 'chess.js';
import { type CSSProperties, memo, type PointerEvent, useEffect, useRef, useState } from 'react';
import { type BoardPiece, PIECE_NAME, piecesOf } from '../lib/chess.ts';
import type { KingMark } from '../lib/ending.ts';
import type { Color } from '../lib/types.ts';
import { EmblemIcon } from './EmblemIcon.tsx';
import { Piece } from './Piece.tsx';

export type Tone = 'played' | 'best';

export interface Arrow {
  from: Square;
  to: Square;
  tone: Tone;
  /** The move is already on the board, so keep its arrow under the piece that made it. */
  made?: boolean;
}

export interface Mark {
  square: Square;
  tone: Tone;
  text: string;
}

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
  mark?: Mark | null;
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
  arrows = [],
  mark,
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

  let pieces = tracked.pieces;
  if (tracked.fen !== fen) {
    pieces = track(tracked.pieces, fen);
    setTracked({ fen, pieces });
    setPromotion(null);
    if (selected && !pieces.some((piece) => piece.square === selected)) setSelected(null);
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

  const tryMove = (from: Square, to: Square, viaDrag: boolean): boolean => {
    const destination = destinations?.get(from)?.find((candidate) => candidate.to === to);
    if (!destination) return false;
    setSelected(null);
    setDropped(viaDrag ? to : null);
    if (destination.promotion) setPromotion({ from, to });
    else onMove?.(from + to);
    return true;
  };

  const locate = (event: PointerEvent, rect: DOMRect): Square | null => {
    const x = Math.floor(((event.clientX - rect.left) / rect.width) * 8);
    const y = Math.floor(((event.clientY - rect.top) / rect.height) * 8);
    return x < 0 || x > 7 || y < 0 || y > 7 ? null : squareAt(x, y, orientation);
  };

  const onPointerDown = (event: PointerEvent) => {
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
      square,
      element,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      touch: event.pointerType !== 'mouse',
      wasSelected: selected === square,
      rect,
    };
    setSelected(square);
  };

  const onPointerMove = (event: PointerEvent) => {
    const active = drag.current;
    if (!active) return;
    if (!active.moved) {
      if (Math.hypot(event.clientX - active.startX, event.clientY - active.startY) < DRAG_THRESHOLD) return;
      active.moved = true;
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
    if (!active) return;
    drag.current = null;
    setHover(null);
    if (!active.moved) {
      if (active.wasSelected) setSelected(null);
      return;
    }
    const square = event.type === 'pointercancel' ? null : locate(event, active.rect);
    if (square && tryMove(active.square, square, true)) {
      active.element.classList.remove('dragging', 'touch');
      active.element.style.transform = place(square, orientation).transform as string;
      return;
    }
    settle(active);
  };

  const cancelPromotion = () => {
    setPromotion(null);
    setDropped(null);
  };

  const lastSquares = lastMove ? [lastMove.from, lastMove.to] : [];

  return (
    <div
      ref={boardRef}
      className={`board${destinations ? ' interactive' : ''}${final ? ' final' : ''}`}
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
      {arrows.some(({ made }) => !made) && <Arrows arrows={arrows.filter(({ made }) => !made)} orientation={orientation} />}
      {mark && (
        <div className="square mark-holder" style={place(mark.square, orientation)}>
          <span className={`mark ${mark.tone}`}>{mark.text}</span>
        </div>
      )}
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
          onPick={(type) => onMove?.(promotion.from + promotion.to + type)}
          onCancel={cancelPromotion}
        />
      )}
    </div>
  );
});

function Arrows({ arrows, orientation }: { arrows: Arrow[]; orientation: Color }) {
  return (
    <svg className={`arrows${arrows[0].made ? ' made' : ''}`} viewBox="0 0 8 8" aria-hidden="true">
      {arrows.map(({ from, to, tone, made }) => {
        const a = position(from, orientation);
        const b = position(to, orientation);
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        // A made move leaves its origin empty and its head must show beside the piece.
        const tail = made ? 0 : 0.32;
        const tip = length - (made ? 0.34 : 0.08);
        const neck = tip - 0.36;
        const half = 0.085;
        return (
          <path
            key={`${from}${to}${tone}`}
            className={`arrow ${tone}`}
            data-arrow={`${tone}:${from}${to}`}
            transform={`translate(${a.x + 0.5} ${a.y + 0.5}) rotate(${angle})`}
            d={`M${tail} ${-half}H${neck}V-.25L${tip} 0L${neck} .25V${half}H${tail}A${half} ${half} 0 0 1 ${tail} ${-half}Z`}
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
