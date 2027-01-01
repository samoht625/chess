import type { Haptic, KV, SitePage } from '../platform.ts';

/** Messages between the app and the native iOS shell. */
export interface ShellInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** Centre and width of the hinge when the system reports one. `active` while the device is partly folded. */
  fold?: { x: number; y: number; size: number; active?: boolean };
  /** Parts of the screen a camera or the system covers. */
  occlusions?: Rect[];
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Boot {
  store: Record<string, string>;
  insets: ShellInsets;
  haptics: boolean;
  tablet?: boolean;
}

export interface Shell {
  pause(on: boolean): void;
  insets(insets: ShellInsets): void;
  keyboard(height: number): void;
  audio(): void;
  /** A key the shell caught before the page had the keyboard. */
  key(key: string, command: boolean): void;
}

export type Message =
  | { t: 'ready' }
  | { t: 'store'; key: string; value: string | null }
  | { t: 'haptic'; kind: Haptic }
  | { t: 'hapticsOn'; on: boolean }
  | { t: 'match'; on: boolean }
  | { t: 'typing'; on: boolean }
  | { t: 'open'; page: SitePage }
  | { t: 'log'; text: string };

declare global {
  interface Window {
    __tinychessBoot?: Boot;
    __tinychessShell?: Shell;
    webkit?: { messageHandlers?: { tinychess?: { postMessage(message: Message): void } } };
  }
}

export const boot: Boot = (typeof window === 'undefined' ? undefined : window.__tinychessBoot) ?? {
  store: {},
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
  haptics: false,
};

export function send(message: Message) {
  window.webkit?.messageHandlers?.tinychess?.postMessage(message);
}

/** A store that reads from memory and tells the shell about every change. */
export function shellKV(initial: Record<string, string>, write: (key: string, value: string | null) => void): KV {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      if (values.get(key) === value) return;
      values.set(key, value);
      write(key, value);
    },
    removeItem(key) {
      if (values.delete(key)) write(key, null);
    },
  };
}
