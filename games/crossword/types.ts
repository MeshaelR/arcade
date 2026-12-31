export interface CwEntry {
  /** Printed clue number. */
  num: number;
  /** 0 across, 1 down */
  dir: 0 | 1;
  start: number;
  len: number;
  answer: string;
  clue: string;
}

export interface CwPuzzle {
  seed: number;
  variant: string;
  /** Cells along one side: 5, 7 or 9. */
  size: number;
  /** Index into the level's pattern list (grid.ts) of the block pattern that finally filled. */
  pattern: number;
  /** size * size chars: a-z, '#' for a block. */
  solution: string;
  /** Across entries first, then down, each in clue-number order. */
  entries: CwEntry[];
  /** Clue number per cell, 0 when none. */
  nums: number[];
}

export interface CwState {
  /** size * size chars: a-z typed or revealed, '.' empty, '#' block. */
  g: string;
  /** size * size chars: '.' normal, 'r' revealed (locked), 'x' checked wrong (clears when edited). */
  f: string;
  sel: number;
  dir: 0 | 1;
  /** Letters typed. */
  moves: number;
  hints: number;
}
