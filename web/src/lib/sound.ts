/**
 * Small synthesised sounds for the card games: no asset files, nothing to download or precache.
 * The AudioContext is created on the first user gesture (browsers refuse it before) and resumed whenever it is found
 * suspended (iOS suspends it when the app is backgrounded). Everything is quiet and nothing here ever throws.
 */
import { settings } from './settings.svelte';

export type SoundName = 'place' | 'flip' | 'deal' | 'run' | 'win' | 'bad';

const MASTER_GAIN = 0.15;

type Ctor = typeof AudioContext;
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let dealCount = 0;

function audioCtor(): Ctor | undefined {
  const w = globalThis as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
  return w.AudioContext ?? w.webkitAudioContext;
}

/** Call from a pointer/key handler: creates the context inside the gesture and wakes it when it is suspended. */
export function unlockSound(): void {
  try {
    if (!settings.sound) return;
    if (!ctx) {
      const C = audioCtor();
      if (!C) return;
      ctx = new C();
      master = ctx.createGain();
      master.gain.value = MASTER_GAIN;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  } catch {
    ctx = null;
  }
}

function noiseBuffer(c: AudioContext): AudioBuffer {
  if (noise) return noise;
  const n = Math.floor(c.sampleRate * 0.25);
  const b = c.createBuffer(1, n, c.sampleRate);
  const d = b.getChannelData(0);
  // a fixed pseudo-random sequence: the same tick every time, and no Math.random
  let s = 12345;
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    d[i] = s / 2147483648 - 1;
  }
  noise = b;
  return b;
}

/** A burst of filtered noise: the card on cloth. */
function tick(c: AudioContext, at: number, o: { dur: number; freq: number; q?: number; type?: BiquadFilterType; gain: number; sweepTo?: number }): void {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const f = c.createBiquadFilter();
  f.type = o.type ?? 'bandpass';
  f.frequency.setValueAtTime(o.freq, at);
  if (o.sweepTo) f.frequency.exponentialRampToValueAtTime(o.sweepTo, at + o.dur);
  f.Q.value = o.q ?? 0.9;
  const g = c.createGain();
  g.gain.setValueAtTime(o.gain, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + o.dur);
  src.connect(f).connect(g).connect(master!);
  src.start(at, 0, o.dur + 0.02);
}

function tone(c: AudioContext, at: number, o: { freq: number; dur: number; gain: number; type?: OscillatorType; to?: number; attack?: number }): void {
  const osc = c.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, at);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, at + o.dur);
  const g = c.createGain();
  const a = o.attack ?? 0.005;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(o.gain, at + a);
  g.gain.exponentialRampToValueAtTime(0.0001, at + o.dur);
  osc.connect(g).connect(master!);
  osc.start(at);
  osc.stop(at + o.dur + 0.03);
}

const NOTE = (semi: number): number => 523.25 * Math.pow(2, semi / 12); // C5 and up

const VOICES: Record<SoundName, (c: AudioContext, t: number) => void> = {
  place(c, t) {
    tick(c, t, { dur: 0.045, freq: 1500, q: 0.8, gain: 0.9 });
    tone(c, t, { freq: 190, to: 110, dur: 0.06, gain: 0.5 });
  },
  flip(c, t) {
    tick(c, t, { dur: 0.06, freq: 3400, sweepTo: 1700, q: 1.1, gain: 0.55 });
  },
  deal(c, t) {
    // a run of these should not sound like one note: nudge the pitch each time
    const k = dealCount++ % 5;
    tick(c, t, { dur: 0.028, freq: 2600 + k * 160, q: 1, gain: 0.4 });
  },
  run(c, t) {
    [0, 4, 7, 12].forEach((s, i) => tone(c, t + i * 0.07, { freq: NOTE(s), dur: 0.28, gain: 0.5, type: 'triangle' }));
  },
  win(c, t) {
    [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => {
      tone(c, t + i * 0.11, { freq: NOTE(s), dur: 0.7, gain: 0.45, type: 'triangle' });
      tone(c, t + i * 0.11, { freq: NOTE(s) * 2, dur: 0.4, gain: 0.12, type: 'sine' });
    });
  },
  bad(c, t) {
    tone(c, t, { freq: 150, to: 62, dur: 0.16, gain: 0.8 });
    tick(c, t, { dur: 0.05, freq: 400, type: 'lowpass', gain: 0.5 });
  },
};

/** Play one sound, `delayMs` from now. Silent when the setting is off, the browser has no Web Audio, or anything goes wrong. */
export function play(name: SoundName, delayMs = 0): void {
  try {
    if (!settings.sound) return;
    if (!ctx) {
      // never start audio before the person has touched the page: the browser would refuse it and log a warning
      const ua = (globalThis.navigator as { userActivation?: { hasBeenActive: boolean } } | undefined)?.userActivation;
      if (ua && !ua.hasBeenActive) return;
      unlockSound();
    }
    const c = ctx;
    if (!c || !master) return;
    if (c.state === 'suspended') void c.resume().catch(() => undefined);
    VOICES[name](c, c.currentTime + Math.max(0, delayMs) / 1000 + 0.005);
  } catch {
    /* sound is a nicety */
  }
}
