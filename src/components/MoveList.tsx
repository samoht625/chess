import { memo, useEffect, useRef } from 'react';
import type { MoveRecord, Tag } from '../lib/types.ts';

interface Props {
  moves: MoveRecord[];
  /** Number of moves played in the position on the board. */
  current: number;
  onSelect: (count: number) => void;
  tags?: Map<number, Tag>;
}

export const tagClass = (tag: Tag) => `tag-${tag.toLowerCase().replace(' ', '-')}`;

export const MoveList = memo(function MoveList({ moves, current, onSelect, tags }: Props) {
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = ref.current;
    const active = list?.querySelector<HTMLElement>('[aria-current]');
    if (!list) return;
    if (!active) {
      list.scrollTo({ top: 0, left: 0 });
      return;
    }
    // scrollIntoView would also scroll the page, so move only the list.
    list.scrollTo({
      top: active.offsetTop - list.clientHeight / 2 + active.offsetHeight / 2,
      left: active.offsetLeft - list.clientWidth / 2 + active.offsetWidth / 2,
    });
  }, [current, moves.length]);

  const rows = [];
  for (let i = 0; i < moves.length; i += 2) rows.push(i);
  return (
    <ol ref={ref} className="moves" aria-label="Moves">
      {rows.map((i) => (
        <li key={i}>
          <span className="number">{i / 2 + 1}.</span>
          {[i, i + 1].map((ply) => {
            const move = moves[ply];
            if (!move) return null;
            const tag = tags?.get(ply);
            return (
              <button
                key={ply}
                type="button"
                className={tag ? tagClass(tag) : undefined}
                aria-current={current === ply + 1 ? 'step' : undefined}
                onClick={() => onSelect(ply + 1)}
              >
                {move.san}
              </button>
            );
          })}
        </li>
      ))}
    </ol>
  );
});
