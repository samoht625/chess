import { memo, useEffect, useRef } from 'react';
import type { MoveRecord, Tag } from '../lib/types.ts';

interface Props {
  moves: MoveRecord[];
  /** Number of moves played in the position on the board. */
  current: number;
  onSelect: (count: number) => void;
  tags?: Map<number, Tag>;
  /** Index of the lesson on each move that has one. */
  lessons?: Map<number, number>;
  onLesson?: (index: number) => void;
}

export const tagClass = (tag: Tag) => `tag-${tag.toLowerCase().replace(' ', '-')}`;

export const MoveList = memo(function MoveList({ moves, current, onSelect, tags, lessons, onLesson }: Props) {
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = ref.current;
    if (!list) return;
    const reveal = () => {
      const active = list.querySelector<HTMLElement>('[aria-current]');
      // scrollIntoView would also scroll the page, so move only the list.
      list.scrollTo({
        top: active ? active.offsetTop - list.clientHeight / 2 + active.offsetHeight / 2 : 0,
        left: active ? active.offsetLeft - list.clientWidth / 2 + active.offsetWidth / 2 : 0,
      });
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    return () => observer.disconnect();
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
            const lesson = lessons?.get(ply);
            if (lesson !== undefined && tag) {
              return (
                <span key={ply} className="lesson-cell">
                  <button type="button" aria-current={current === ply + 1 ? 'step' : undefined} onClick={() => onSelect(ply + 1)}>
                    {move.san}
                  </button>
                  <button
                    type="button"
                    className={`lesson-link ${tagClass(tag)}`}
                    aria-label={`Open lesson ${lesson + 1}`}
                    onClick={() => onLesson?.(lesson)}
                  >
                    {lesson + 1}
                  </button>
                </span>
              );
            }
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
