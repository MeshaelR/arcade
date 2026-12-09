/**
 * The win: every card leaves its pile in turn, falls under gravity, bounces off the bottom edge of the table and
 * leaves sideways. Pure maths (keyframes for the Web Animations API), deterministic: the variety comes from the card id.
 */
export const FALL_MS = 1400;
/** All cards have been launched by this time, however many there are, so the whole show lasts LAUNCH_MS + FALL_MS. */
export const LAUNCH_MS = 1000;
export const CELEBRATE_MS = LAUNCH_MS + FALL_MS;

export interface FallInput {
  x0: number;
  y0: number;
  cw: number;
  ch: number;
  /** Table size. */
  W: number;
  H: number;
  /** Any integer that differs per card. */
  seed: number;
}
export interface FallFrame {
  /** 0..1 along FALL_MS. */
  offset: number;
  x: number;
  y: number;
  /** Degrees. */
  rot: number;
}

/** Cheap integer hash to [0,1): the same card always flies the same way. */
export function unit(seed: number, salt: number): number {
  let h = (Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

export function fallFrames(i: FallInput, steps = 70): FallFrame[] {
  const T = FALL_MS / 1000;
  const floor = Math.max(i.y0, i.H - i.ch);
  const g = 3.2 * i.H; // px/s^2: a drop across the table takes about 0.7 s
  const dir = unit(i.seed, 1) < 0.5 ? -1 : 1;
  const dist = dir > 0 ? i.W - i.x0 : i.x0 + i.cw;
  const vx = (dir * (dist + i.cw * 0.5)) / (T * 0.82); // off the edge with time to spare
  let vy = -(0.08 + 0.3 * unit(i.seed, 2)) * Math.sqrt(g * i.H);
  const spin = dir * (90 + 260 * unit(i.seed, 3));
  let x = i.x0;
  let y = i.y0;
  const out: FallFrame[] = [{ offset: 0, x, y, rot: 0 }];
  const sub = 4;
  const h = T / steps / sub;
  for (let s = 1; s <= steps; s++) {
    for (let k = 0; k < sub; k++) {
      x += vx * h;
      vy += g * h;
      y += vy * h;
      if (y >= floor && vy > 0) {
        y = floor;
        vy = -vy * 0.74;
      }
    }
    out.push({ offset: s / steps, x, y, rot: spin * ((s / steps) * T) });
  }
  return out;
}
