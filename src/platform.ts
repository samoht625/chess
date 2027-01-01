import type { Transport } from './engine/engine.ts';

/**
 * Hooks the iOS shell fills in before the app starts. The web build keeps
 * these defaults, which leave browser behaviour as it is.
 */

export const HAPTICS = ['pickup', 'drop', 'capture', 'check', 'win', 'loss', 'draw', 'lowtime', 'step', 'found'] as const;
/** The moments worth feeling. Each has a pattern in ios/TinyChess/Haptics.swift. */
export type Haptic = (typeof HAPTICS)[number];

/** Pages outside the app. */
export type SitePage = 'privacy' | 'support' | 'source';

export interface KV {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface Platform {
  native: boolean;
  /** The app runs on an iPad, where a keyboard is likely. */
  tablet: boolean;
  /** The device can play haptics. */
  haptics: boolean;
  /** What the player is called at the board. */
  playerName: string;
  /** Whether a streak's days follow the device's own time zone. */
  localDays: boolean;
  /** Where games and settings live; null uses the browser's localStorage. */
  store: KV | null;
  /** Starts the engine whose script is at `url`; null runs that script in a worker directly. */
  engine: ((url: string) => Transport) | null;
  haptic(kind: Haptic): void;
  hapticsOn(on: boolean): void;
  /** A game is being played. */
  inMatch(on: boolean): void;
  /** Opens a page in the browser. */
  openPage(page: SitePage): void;
}

export const platform: Platform = {
  native: false,
  tablet: false,
  haptics: false,
  playerName: 'Tido',
  localDays: false,
  store: null,
  engine: null,
  haptic: () => {},
  hapticsOn: () => {},
  inMatch: () => {},
  openPage: (page) => void window.open(`/${page}`, '_blank', 'noopener'),
};

let paused = false;
const pauseListeners = new Set<(paused: boolean) => void>();

/** True while the app is in the background or covered by the system. */
export const isSuspended = () => paused;

export function setSuspended(next: boolean) {
  if (next === paused) return;
  paused = next;
  for (const listener of pauseListeners) listener(next);
}

export function onSuspend(listener: (paused: boolean) => void) {
  pauseListeners.add(listener);
  return () => void pauseListeners.delete(listener);
}

/** Resolves at once in the foreground, otherwise when the app comes back. */
export function whenActive(): Promise<void> {
  if (!paused) return Promise.resolve();
  return new Promise((resolve) => {
    const off = onSuspend((now) => {
      if (now) return;
      off();
      resolve();
    });
  });
}

const audioListeners = new Set<() => void>();
/** The system handed the audio output back, for example after a phone call. */
export function audioReturned() {
  for (const listener of audioListeners) listener();
}
export function onAudioReturned(listener: () => void) {
  audioListeners.add(listener);
}
