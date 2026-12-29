let context: AudioContext | null = null;
let enabled = true;

export const setSoundEnabled = (on: boolean) => void (enabled = on);

/** Browsers only start audio from a user gesture, so call this from one. */
export function unlockSound() {
  context ??= new AudioContext({ latencyHint: 'interactive' });
  if (context.state !== 'running') void context.resume();
}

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

function tone(at: number, from: number, to: number, duration: number, volume: number, type: OscillatorType) {
  if (!context) return;
  const oscillator = new OscillatorNode(context, { type, frequency: from });
  const gain = new GainNode(context, { gain: 0 });
  oscillator.frequency.exponentialRampToValueAtTime(to, at + duration);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(at);
  oscillator.stop(at + duration + 0.02);
}

export type Sound = 'move' | 'capture' | 'check' | 'end' | 'low-time';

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
    case 'end':
      tone(now, 392, 391, 0.4, 0.1, 'triangle');
      return tone(now + 0.14, 523, 522, 0.6, 0.1, 'triangle');
    case 'low-time':
      return tone(now, 880, 878, 0.12, 0.08, 'triangle');
    default: {
      const unknown: never = sound;
      return unknown;
    }
  }
}

export const soundFor = (san: string): Sound => (/[+#]/.test(san) ? 'check' : san.includes('x') ? 'capture' : 'move');
