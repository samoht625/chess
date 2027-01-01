import type { ShellInsets } from './bridge.ts';

export interface Layout {
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** A covered top corner that only the first row has to keep clear of. */
  corner: { side: 'left' | 'right'; width: number; height: number } | null;
  /** Where a hinge divides the screen, and the room to leave on each side of it. */
  fold: { axis: 'x' | 'y'; at: number; gap: number } | null;
}

/** Controls may reach this far into the bottom inset, as the system's own floating bars do. */
const HOME_SLACK = 10;
const MAX_CORNER = 110;

/**
 * The folded iPhone Duo keeps a whole side column free although only its top corner holds
 * the camera. This finds that corner, so the rest of the column can go to the board.
 */
function cornerOf({ left, right, occlusions = [] }: ShellInsets, width: number, height: number): Layout['corner'] {
  if (width > height || width >= 600 || left > 0 === right > 0) return null;
  const side = right > 0 ? 'right' : 'left';
  const band = side === 'right' ? right : left;
  const inBand = occlusions.filter((r) => (side === 'right' ? r.x + r.width > width - band + 1 : r.x < band - 1));
  if (!inBand.length) return null;
  const bottom = Math.max(...inBand.map((r) => r.y + r.height));
  if (bottom > MAX_CORNER) return null;
  const reach = Math.max(band, ...inBand.map((r) => (side === 'right' ? width - r.x : r.x + r.width)));
  return { side, width: Math.ceil(reach), height: Math.ceil(bottom) };
}

export function layoutFor(insets: ShellInsets, width: number, height: number): Layout {
  const { top, right, bottom, left, fold } = insets;
  const layout: Layout = { top, right, bottom: Math.max(Math.min(bottom, 20), bottom - HOME_SLACK), left, corner: cornerOf(insets, width, height), fold: null };
  if (layout.corner) layout[layout.corner.side] = 0;
  if (fold) {
    const centred = (at: number, length: number) => Math.abs(at - length / 2) < length * 0.1;
    // Side by side, the halves always meet at the hinge. Stacked, only a bent hinge divides them.
    if (width > height && centred(fold.x, width)) layout.fold = { axis: 'x', at: fold.x, gap: fold.active ? Math.max(16, Math.min(24, fold.size / 2)) : 12 };
    else if (width <= height && width >= 600 && height >= 760 && fold.active && centred(fold.y, height))
      layout.fold = { axis: 'y', at: fold.y, gap: Math.max(12, Math.min(20, fold.size / 2)) };
  }
  return layout;
}
