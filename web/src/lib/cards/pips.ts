/**
 * The traditional pip layouts, on the card's 100 x 140 grid. Each entry is a pip's centre; `f` marks the pips of the
 * lower half, which stand on their heads. The ace is a single big pip (drawn larger by the face).
 */
export interface Pip {
  x: number;
  y: number;
  f?: true;
}
const L = 34;
const C = 50;
const R = 66;
const pair = (y: number, f?: true): Pip[] => [f ? { x: L, y, f } : { x: L, y }, f ? { x: R, y, f } : { x: R, y }];
const one = (y: number, f?: true): Pip => (f ? { x: C, y, f } : { x: C, y });

export const PIPS: readonly (readonly Pip[])[] = [
  [one(70)], // ace
  [one(34), one(106, true)],
  [one(34), one(70), one(106, true)],
  [...pair(34), ...pair(106, true)],
  [...pair(34), one(70), ...pair(106, true)],
  [...pair(34), ...pair(70), ...pair(106, true)],
  [...pair(34), one(52), ...pair(70), ...pair(106, true)],
  [...pair(34), one(52), ...pair(70), one(88, true), ...pair(106, true)],
  [...pair(34), ...pair(57), one(70), ...pair(83, true), ...pair(106, true)],
  [...pair(34), one(45.5), ...pair(57), ...pair(83, true), one(94.5, true), ...pair(106, true)],
];
