import { useSyncExternalStore } from 'react';

/** Matches the portrait block in styles.css. */
export const PORTRAIT = '(max-aspect-ratio: 1/1)';
export const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', notify);
      return () => media.removeEventListener('change', notify);
    },
    () => window.matchMedia(query).matches,
  );
}
