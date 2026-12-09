/**
 * Small synthesised sounds for the card games: no asset files, nothing to download or precache.
 *
 * The rules, learned from iOS: a sound is only ever scheduled onto a context that is RUNNING (the clock of a suspended
 * or interrupted context stands still, so anything queued on it fires in one pile when it wakes up; such a sound is
 * dropped instead). The context is created inside a real gesture (pointerup, touchend, click, keydown: not pointerdown, which
 * is no activation on a touch screen) and woken by the next gesture, by the page becoming visible again and by its own
 * statechange, whenever it is found suspended or 'interrupted' (WebKit's state after a phone call, Siri or backgrounding).
 * Everything is quiet and nothing here ever throws.
 */
import { settings } from './settings.svelte';

export type SoundName = 'place' | 'flip' | 'deal' | 'run' | 'win' | 'bad';

const MASTER_GAIN = 0.15;
/** A sound asked for while the context is waking up is played only if it wakes within this long, else dropped. */
const WAKE_WINDOW_MS = 150;
/** Never queue more than this many sounds for a waking context (a deal is 28 ticks). */
const MAX_PENDING = 6;
/** A sound further in the future than this is not scheduled at all. */
const MAX_AHEAD_MS = 3000;

type Ctor = typeof AudioContext;
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let dealCount = 0;
let pending: { name: SoundName; delayMs: number; at: number }[] = [];

function audioCtor(): Ctor | undefined {
  const w = globalThis as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
  return w.AudioContext ?? w.webkitAudioContext;
}

/** Running, as opposed to suspended, closed or WebKit's non-standard 'interrupted'. */
const running = (c: AudioContext): boolean => (c.state as string) === 'running';

/** Ask a context that is not running to run; sounds queued meanwhile play if it wakes in time, else they are dropped. */
let waking = false;
function wake(c: AudioContext): void {
  if (waking) return;
  waking = true;
  setTimeout(() => (waking = false), 1000); // a resume() that never settles must not block the next try
  void c
    .resume()
    .then(() => {
      waking = false;
      const now = performance.now();
      const todo = pending.filter((p) => now - p.at <= WAKE_WINDOW_MS);
      pending = [];
      if (running(c)) for (const p of todo) play(p.name, Math.max(0, p.delayMs - (now - p.at)));
    })
    .catch(() => {
      waking = false;
      pending = [];
    });
}

function onStateChange(): void {
  if (ctx && !running(ctx) && (ctx.state as string) !== 'closed' && !document.hidden) wake(ctx);
}

/**
 * Call from a real gesture: creates the context if there is none and wakes it when it is not running. The page itself
 * calls this from document-level pointerup/touchend/click/keydown listeners (below), so a game need not.
 */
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
      ctx.onstatechange = onStateChange;
    }
    if (!running(ctx)) wake(ctx);
  } catch {
    try {
      void ctx?.close();
    } catch {
      /* nothing to close */
    }
    ctx = null;
    master = null;
  }
}

if (typeof document !== 'undefined') {
  // pointerup, touchend and click are activation events on a touch screen; pointerdown is not
  for (const ev of ['pointerup', 'touchend', 'click', 'keydown'] as const) document.addEventListener(ev, unlockSound, { capture: true, passive: true });
  // coming back from the lock screen, another app or a call: the context is likely suspended or interrupted
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && ctx && !running(ctx)) wake(ctx);
  });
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

/**
 * Play one sound, `delayMs` from now. Silent when the setting is off, there is no context yet (it is made by the first
 * gesture), the browser has no Web Audio, or anything goes wrong. On a context that is not running the sound is dropped
 * (or, for a moment, held until the context has woken: see WAKE_WINDOW_MS), never queued onto its frozen clock.
 */
export function play(name: SoundName, delayMs = 0): void {
  try {
    if (!settings.sound) return;
    const c = ctx;
    if (!c || !master) return;
    if (delayMs > MAX_AHEAD_MS) return;
    if (!running(c)) {
      if ((c.state as string) !== 'closed' && pending.length < MAX_PENDING && name !== 'deal') pending.push({ name, delayMs, at: performance.now() });
      if ((c.state as string) !== 'closed') wake(c);
      return;
    }
    VOICES[name](c, c.currentTime + Math.max(0, delayMs) / 1000 + 0.005);
  } catch {
    /* sound is a nicety */
  }
}
