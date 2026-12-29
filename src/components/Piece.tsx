import type { PieceSymbol } from 'chess.js';
import { memo } from 'react';
import type { Color } from '../lib/types.ts';
import { PIECE_PATHS } from './piecePaths.ts';

export const Piece = memo(function Piece({ color, type }: { color: Color; type: PieceSymbol }) {
  return (
    <svg className={`glyph glyph-${color}`} viewBox="0.55 0.4 8.9 8.9" aria-hidden="true">
      {PIECE_PATHS[color + type].map(({ d, scaled }) => (
        <path
          key={d}
          d={d}
          transform={scaled ? 'scale(.26458)' : 'matrix(1.07361 0 0 1 -.233 -286.97)'}
          strokeWidth={scaled ? 1.36 : 0.35}
        />
      ))}
    </svg>
  );
});
