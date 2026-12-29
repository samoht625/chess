import type { Emblem } from '../lib/ending.ts';

const PATHS: Record<Emblem, string> = {
  crown: 'M4.5 17.5 3.5 7.5l4.8 3.7L12 5l3.7 6.2 4.8-3.7-1 10z',
  mate: 'M9.8 4.5 7.8 19.5M16.2 4.5l-2 15M4.8 9.3h15M4.2 14.7h15',
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 7.8V12l2.8 2',
  flag: 'M6.5 20.5V4M6.5 4.8h11.5l-2.5 4 2.5 4H6.5z',
  half: 'M17.5 4.5l-11 15M4.8 6 7.3 4.3v6.6M14.2 15.2c.3-2.2 4.4-2.2 4.4.2 0 1.6-2.4 2.4-4.4 4.6h4.6',
};

export function EmblemIcon({ emblem }: { emblem: Emblem }) {
  return (
    <svg className={`emblem-icon emblem-${emblem}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[emblem]} />
    </svg>
  );
}
