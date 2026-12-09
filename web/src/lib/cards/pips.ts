/**
 * The traditional pip layouts. A pip is one of three columns (L, C, R: the card face puts them at 28%, 50% and 72% of the
 * width) and a row `t` from 0 (top of the pip region) to 1 (bottom). `f` marks the lower half, which stands on its head
 * as on a real card. The ace is one big pip in the middle. Positions are fractions, so the face scales them to its own
 * pip region (see faceLayout.ts).
 */
export interface Pip {
  /** 0 left column, 1 centre, 2 right column. */
  c: 0 | 1 | 2;
  /** 0 = top row .. 1 = bottom row of the region. */
  t: number;
  f?: true;
}
const pair = (t: number, f?: true): Pip[] => [f ? { c: 0, t, f } : { c: 0, t }, f ? { c: 2, t, f } : { c: 2, t }];
const one = (t: number, f?: true): Pip => (f ? { c: 1, t, f } : { c: 1, t });

export const PIPS: readonly (readonly Pip[])[] = [
  [one(0.5)], // ace
  [one(0), one(1, true)],
  [one(0), one(0.5), one(1, true)],
  [...pair(0), ...pair(1, true)],
  [...pair(0), one(0.5), ...pair(1, true)],
  [...pair(0), ...pair(0.5), ...pair(1, true)],
  [...pair(0), one(0.25), ...pair(0.5), ...pair(1, true)],
  [...pair(0), one(0.25), ...pair(0.5), one(0.75, true), ...pair(1, true)],
  [...pair(0), ...pair(1 / 3), one(0.5), ...pair(2 / 3, true), ...pair(1, true)],
  [...pair(0), one(1 / 6), ...pair(1 / 3), ...pair(2 / 3, true), one(5 / 6, true), ...pair(1, true)],
];
