import { isSuspended, onAudioReturned, onSuspend } from '../platform.ts';
import type { Outcome } from './types.ts';

let context: AudioContext | null = null;
let enabled = true;

export const setSoundEnabled = (on: boolean) => void (enabled = on);

/** Browsers only start audio from a user gesture, so call this from one. */
export function unlockSound() {
  if (isSuspended()) return;
  context ??= new AudioContext({ latencyHint: 'interactive' });
  if (context.state !== 'running') context.resume().catch(() => {});
}

const wake = () => {
  if (context && !isSuspended() && context.state !== 'running') context.resume().catch(() => {});
};
onSuspend((paused) => {
  if (!context) return;
  if (paused) context.suspend().catch(() => {});
  else wake();
});
onAudioReturned(wake);

/** A short wooden knock: filtered noise for the contact, a falling sine for the body. */
function knock(at: number, pitch: number, volume: number) {
  if (!context) return;
  const length = Math.floor(context.sampleRate * 0.05);
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 6;
  const noise = new AudioBufferSourceNode(context, { buffer });
  const filter = new BiquadFilterNode(context, { type: 'bandpass', frequency: pitch * 7, Q: 1.1 });
  const noiseGain = new GainNode(context, { gain: volume * 0.9 });
  noise.connect(filter).connect(noiseGain).connect(context.destination);
  noise.start(at);
  tone(at, pitch * 1.5, pitch, 0.09, volume, 'sine');
}

function tone(
  at: number,
  from: number,
  to: number,
  duration: number,
  volume: number,
  type: OscillatorType,
  attack = 0.004,
) {
  if (!context) return;
  const oscillator = new OscillatorNode(context, { type, frequency: from });
  const gain = new GainNode(context, { gain: 0 });
  oscillator.frequency.exponentialRampToValueAtTime(to, at + duration);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(at);
  oscillator.stop(at + duration + 0.02);
}

/** A soft bell: the note with a quiet octave above it that fades first. */
function bell(at: number, pitch: number, duration: number, volume: number) {
  tone(at, pitch, pitch * 0.999, duration, volume, 'sine', 0.012);
  tone(at, pitch * 2, pitch * 1.998, duration * 0.55, volume * 0.28, 'sine', 0.008);
}

export type Sound = 'move' | 'capture' | 'check' | 'low-time' | 'found' | 'miss' | Outcome;

export function play(sound: Sound) {
  if (!enabled || context?.state !== 'running') return;
  const now = context.currentTime + 0.005;
  switch (sound) {
    case 'move':
      return knock(now, 190, 0.32);
    case 'capture':
      knock(now, 260, 0.34);
      return knock(now + 0.045, 150, 0.36);
    case 'check':
      knock(now, 200, 0.3);
      return tone(now + 0.03, 740, 735, 0.2, 0.08, 'triangle');
    case 'win':
      // C major, rolled upwards.
      [261.63, 329.63, 392, 523.25].forEach((pitch, i) => bell(now + i * 0.095, pitch, 1.5 - i * 0.08, 0.1));
      return;
    case 'loss':
      // A minor, falling onto a low thud.
      [329.63, 261.63].forEach((pitch, i) => bell(now + i * 0.17, pitch, 0.9, 0.085));
      tone(now + 0.34, 92, 52, 0.5, 0.3, 'sine', 0.008);
      [110, 164.81, 220].forEach((pitch) => bell(now + 0.34, pitch, 1.6, 0.065));
      return;
    case 'draw':
      bell(now, 440, 0.8, 0.09);
      return bell(now + 0.2, 329.63, 1.1, 0.09);
    case 'found':
      bell(now + 0.06, 587.33, 0.5, 0.055);
      return bell(now + 0.16, 880, 0.7, 0.055);
    case 'miss':
      return knock(now + 0.05, 105, 0.34);
    case 'low-time':
      return tone(now, 880, 878, 0.12, 0.08, 'triangle');
    default: {
      const unknown: never = sound;
      return unknown;
    }
  }
}

export const soundFor = (san: string): Sound => (/[+#]/.test(san) ? 'check' : san.includes('x') ? 'capture' : 'move');
