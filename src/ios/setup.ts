// Imported first by the iOS entry, so every module of the app sees these settings.
import { platform } from '../platform.ts';
import { boot, send, shellKV } from './bridge.ts';
import { bundledTransport } from './engine.ts';

let on = true;
let inMatch = false;

platform.native = true;
platform.haptics = boot.haptics;
platform.tablet = boot.tablet === true;
platform.playerName = 'You';
platform.localDays = true;
platform.store = shellKV(boot.store, (key, value) => send({ t: 'store', key, value }));
platform.engine = bundledTransport;
platform.haptic = (kind) => {
  if (on && boot.haptics) send({ t: 'haptic', kind });
};
platform.hapticsOn = (value) => {
  on = value;
  send({ t: 'hapticsOn', on: value });
};
platform.inMatch = (value) => {
  if (value === inMatch) return;
  inMatch = value;
  send({ t: 'match', on: value });
};
platform.openPage = (page) => send({ t: 'open', page });

// WebKit runs its own audio session; ambient follows the silent switch and mixes with other audio.
try {
  const audio = (navigator as { audioSession?: { type: string } }).audioSession;
  if (audio) audio.type = 'ambient';
} catch {
  // The shell's own session still applies.
}

document.documentElement.dataset.native = 'ios';
if (platform.tablet) document.documentElement.dataset.tablet = '';
