const PATHS = {
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8 5.5v13M16 5.5v13',
  next: 'M9.5 5.5 16 12l-6.5 6.5',
  prev: 'M14.5 5.5 8 12l6.5 6.5',
  last: 'M7 5.5 13.5 12 7 18.5M17.5 5.5v13',
  first: 'M17 5.5 10.5 12l6.5 6.5M6.5 5.5v13',
  flip: 'M7.5 4v15.5M7.5 19.5 4 16M7.5 19.5 11 16M16.5 20V4.5M16.5 4.5 13 8M16.5 4.5 20 8',
  sound: 'M4.5 9.5v5h3.2L12 18V6L7.7 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11',
  muted: 'M4.5 9.5v5h3.2L12 18V6L7.7 9.5zM16 9.8l4.4 4.4M20.4 9.8 16 14.2',
  flag: 'M6 20.5V4.5M6 5h11.5l-2.3 3.9 2.3 3.9H6',
  draw: 'M5 9.5h14M5 14.5h14',
  minus: 'M6 12h12',
  plus: 'M6 12h12M12 6v12',
  flame: 'M12.6 3c.4 3.4 5.1 5.3 5.1 10.400a5.7 5.7 0 0 1-11.4 0c0-2.3 1.1-4 2.4-5.2.1 1.5.7 2.5 1.6 3C10.1 8.3 10.7 5 12.6 3z',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className={`icon icon-${name}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
