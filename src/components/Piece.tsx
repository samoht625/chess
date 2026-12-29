import type { PieceSymbol } from 'chess.js';
import { memo } from 'react';
import type { Color } from '../lib/types.ts';
import { PIECE_PATHS } from './piecePaths.ts';

export const Piece = memo(function Piece({ color, type }: { color: Color; type: PieceSymbol }) {
  const { cross, body, lines, solids } = PIECE_PATHS[color][type];
  return (
    <svg className={`glyph glyph-${color}`} viewBox="-3 -4 70 70" aria-hidden="true">
      {cross && <path className="glyph-cross" d={cross} />}
      <path className="glyph-body" d={body} />
      {lines && <path className="glyph-lines" d={lines} />}
      {solids && <path className="glyph-solids" d={solids} />}
    </svg>
  );
});
