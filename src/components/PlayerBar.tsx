import type { ReactNode } from 'react';
import { captured } from '../lib/chess.ts';
import type { Color } from '../lib/types.ts';
import { Piece } from './Piece.tsx';

interface Props {
  name: string;
  rating: number;
  color: Color;
  fen: string;
  className: string;
  children: ReactNode;
}

export function PlayerBar({ name, rating, color, fen, className, children }: Props) {
  const { taken, lead } = captured(fen, color);
  const enemy: Color = color === 'w' ? 'b' : 'w';
  return (
    <section className={`player ${className}`}>
      <div className="player-text">
        <div className="player-name">
          <span className={`side side-${color}`} aria-label={color === 'w' ? 'White' : 'Black'} />
          <strong>{name}</strong>
          <span className="player-rating">{rating}</span>
        </div>
        <div className="taken">
          {taken.map((type, i) => (
            <span key={i} className={i && taken[i - 1] !== type ? 'new-kind' : undefined}>
              <Piece color={enemy} type={type} />
            </span>
          ))}
          {lead > 0 && <span className="lead">+{lead}</span>}
        </div>
      </div>
      {children}
    </section>
  );
}
