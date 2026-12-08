/**
 * Sudoku engine: board topology, a counting/random-fill backtracking solver, and a human-technique
 * solver used to grade puzzles. Pure TypeScript, no DOM, no Date, no Math.random.
 *
 * Cells are 0..80 (row-major). Digits are 1..9. Candidate sets are 9-bit masks (bit d-1 = digit d).
 * Units are indexed 0-8 rows, 9-17 columns, 18-26 boxes.
 */
import type { Rng } from '../core/prng';

export const ROW = (i: number): number => (i / 9) | 0;
export const COL = (i: number): number => i % 9;
export const BOX = (i: number): number => 3 * (((i / 27) | 0) % 3) + (((i % 9) / 3) | 0);

export const UNITS: number[][] = [];
for (let r = 0; r < 9; r++) UNITS.push(Array.from({ length: 9 }, (_, c) => r * 9 + c));
for (let c = 0; c < 9; c++) UNITS.push(Array.from({ length: 9 }, (_, r) => r * 9 + c));
for (let b = 0; b < 9; b++) {
  const r0 = 3 * ((b / 3) | 0);
  const c0 = 3 * (b % 3);
  UNITS.push(Array.from({ length: 9 }, (_, k) => (r0 + ((k / 3) | 0)) * 9 + c0 + (k % 3)));
}

/** The 20 cells sharing a row, column or box with each cell. */
export const PEERS: number[][] = Array.from({ length: 81 }, (_, i) => {
  const s = new Set<number>();
  for (const u of [ROW(i), 9 + COL(i), 18 + BOX(i)]) for (const c of UNITS[u]!) if (c !== i) s.add(c);
  return [...s].sort((a, b) => a - b);
});

const POP = new Uint8Array(512);
for (let m = 1; m < 512; m++) POP[m] = (POP[m >> 1] ?? 0) + (m & 1);
export const popcount = (m: number): number => POP[m & 511] ?? 0;
/** Digit (1..9) of the lowest set bit of a non-zero mask. */
const lowDigit = (m: number): number => 32 - Math.clz32(m & -m);

// ---------------------------------------------------------------------------------------------
// Backtracking search (MRV): counts solutions up to `limit`, or fills a grid in random order.
// ---------------------------------------------------------------------------------------------

export interface SearchResult {
  count: number;
  /** The first solution found (digits 1..9), or null. */
  solution: Uint8Array | null;
}

export function search(grid: ArrayLike<number>, limit = 2, rand?: Rng): SearchResult {
  const g = new Uint8Array(81);
  const rows = new Int32Array(9);
  const cols = new Int32Array(9);
  const boxes = new Int32Array(9);
  for (let i = 0; i < 81; i++) {
    const d = grid[i] ?? 0;
    if (d === 0) continue;
    const bit = 1 << (d - 1);
    if ((rows[ROW(i)]! | cols[COL(i)]! | boxes[BOX(i)]!) & bit) return { count: 0, solution: null }; // contradiction
    g[i] = d;
    rows[ROW(i)]! |= bit;
    cols[COL(i)]! |= bit;
    boxes[BOX(i)]! |= bit;
  }
  let count = 0;
  let first: Uint8Array | null = null;
  const dfs = (): void => {
    let best = -1;
    let bestMask = 0;
    let bestN = 10;
    for (let i = 0; i < 81; i++) {
      if (g[i] !== 0) continue;
      const m = ~(rows[(i / 9) | 0]! | cols[i % 9]! | boxes[BOX(i)]!) & 511;
      const n = POP[m]!;
      if (n < bestN) {
        bestN = n;
        best = i;
        bestMask = m;
        if (n <= 1) break;
      }
    }
    if (best < 0) {
      count++;
      if (!first) first = g.slice();
      return;
    }
    if (bestN === 0) return;
    const r = ROW(best);
    const c = COL(best);
    const b = BOX(best);
    const digits: number[] = [];
    for (let d = 1; d <= 9; d++) if (bestMask & (1 << (d - 1))) digits.push(d);
    const order = rand ? rand.shuffle(digits) : digits;
    for (const d of order) {
      const bit = 1 << (d - 1);
      g[best] = d;
      rows[r]! |= bit;
      cols[c]! |= bit;
      boxes[b]! |= bit;
      dfs();
      g[best] = 0;
      rows[r]! &= ~bit;
      cols[c]! &= ~bit;
      boxes[b]! &= ~bit;
      if (count >= limit) return;
    }
  };
  dfs();
  return { count, solution: first };
}

// ---------------------------------------------------------------------------------------------
// Human-technique solver. Ranks: 1 singles; 2 locked candidates + naked pairs;
// 3 hidden pairs + naked triples + X-wing. Always applies the cheapest technique that makes progress.
// ---------------------------------------------------------------------------------------------

export interface LogicResult {
  solved: boolean;
  /** Highest technique rank that was needed (1..3). When unsolved: the highest rank allowed and tried. */
  rank: number;
}

export function logicSolve(grid: ArrayLike<number>, maxRank: number): LogicResult {
  const val = new Uint8Array(81);
  const cand = new Uint16Array(81);
  const rows = new Int32Array(9);
  const cols = new Int32Array(9);
  const boxes = new Int32Array(9);
  let empties = 0;
  for (let i = 0; i < 81; i++) {
    const d = grid[i] ?? 0;
    if (d === 0) {
      empties++;
      continue;
    }
    val[i] = d;
    const bit = 1 << (d - 1);
    rows[ROW(i)]! |= bit;
    cols[COL(i)]! |= bit;
    boxes[BOX(i)]! |= bit;
  }
  for (let i = 0; i < 81; i++) if (val[i] === 0) cand[i] = ~(rows[ROW(i)]! | cols[COL(i)]! | boxes[BOX(i)]!) & 511;

  let dead = false;
  const place = (i: number, d: number): void => {
    val[i] = d;
    cand[i] = 0;
    empties--;
    const bit = ~(1 << (d - 1));
    for (const p of PEERS[i]!) {
      if (val[p] === 0) {
        cand[p] = cand[p]! & bit;
        if (cand[p] === 0) dead = true;
      } else if (val[p] === d) dead = true;
    }
  };

  const singles = (): boolean => {
    let any = false;
    let progress = true;
    while (progress && !dead) {
      progress = false;
      for (let i = 0; i < 81; i++) {
        const c = cand[i]!;
        if (c !== 0 && (c & (c - 1)) === 0) {
          place(i, lowDigit(c));
          progress = true;
        }
      }
      for (let u = 0; u < 27; u++) {
        const cells = UNITS[u]!;
        let once = 0;
        let twice = 0;
        for (let k = 0; k < 9; k++) {
          const c = cand[cells[k]!]!;
          twice |= once & c;
          once |= c;
        }
        let uniq = once & ~twice;
        while (uniq) {
          const bit = uniq & -uniq;
          uniq ^= bit;
          for (let k = 0; k < 9; k++) {
            const cell = cells[k]!;
            if (cand[cell]! & bit) {
              place(cell, lowDigit(bit));
              progress = true;
              break;
            }
          }
        }
      }
      if (progress) any = true;
    }
    return any;
  };

  /** Pointing (box -> line) and claiming (line -> box). */
  const locked = (): boolean => {
    let changed = false;
    for (let u = 0; u < 27; u++) {
      const cells = UNITS[u]!;
      for (let d = 0; d < 9; d++) {
        const bit = 1 << d;
        let n = 0;
        let r = -1;
        let c = -1;
        let b = -1;
        let sameR = true;
        let sameC = true;
        let sameB = true;
        for (let k = 0; k < 9; k++) {
          const cell = cells[k]!;
          if (!(cand[cell]! & bit)) continue;
          n++;
          if (n === 1) {
            r = ROW(cell);
            c = COL(cell);
            b = BOX(cell);
          } else {
            if (ROW(cell) !== r) sameR = false;
            if (COL(cell) !== c) sameC = false;
            if (BOX(cell) !== b) sameB = false;
          }
        }
        if (n < 2) continue;
        if (u >= 18) {
          if (sameR) for (const t of UNITS[r]!) if (BOX(t) !== u - 18 && cand[t]! & bit) ((cand[t] = cand[t]! & ~bit), (changed = true));
          if (sameC) for (const t of UNITS[9 + c]!) if (BOX(t) !== u - 18 && cand[t]! & bit) ((cand[t] = cand[t]! & ~bit), (changed = true));
        } else if (sameB) {
          for (const t of UNITS[18 + b]!) {
            const inUnit = u < 9 ? ROW(t) === u : COL(t) === u - 9;
            if (!inUnit && cand[t]! & bit) ((cand[t] = cand[t]! & ~bit), (changed = true));
          }
        }
      }
    }
    return changed;
  };

  const nakedPairs = (): boolean => {
    let changed = false;
    for (let u = 0; u < 27; u++) {
      const cells = UNITS[u]!;
      for (let a = 0; a < 8; a++) {
        const ca = cand[cells[a]!]!;
        if (POP[ca] !== 2) continue;
        for (let b = a + 1; b < 9; b++) {
          if (cand[cells[b]!] !== ca) continue;
          for (let k = 0; k < 9; k++) {
            if (k === a || k === b) continue;
            const t = cells[k]!;
            if (cand[t]! & ca) ((cand[t] = cand[t]! & ~ca), (changed = true));
          }
        }
      }
    }
    return changed;
  };

  const hiddenPairs = (): boolean => {
    let changed = false;
    const pos = new Int32Array(9);
    for (let u = 0; u < 27; u++) {
      const cells = UNITS[u]!;
      pos.fill(0);
      for (let k = 0; k < 9; k++) {
        const c = cand[cells[k]!]!;
        for (let d = 0; d < 9; d++) if (c & (1 << d)) pos[d]! |= 1 << k;
      }
      for (let a = 0; a < 8; a++) {
        if (POP[pos[a]!] !== 2) continue;
        for (let b = a + 1; b < 9; b++) {
          if (pos[b] !== pos[a]) continue;
          const pair = (1 << a) | (1 << b);
          for (let k = 0; k < 9; k++) {
            if (!(pos[a]! & (1 << k))) continue;
            const t = cells[k]!;
            if (cand[t]! & ~pair) ((cand[t] = cand[t]! & pair), (changed = true));
          }
        }
      }
    }
    return changed;
  };

  const nakedTriples = (): boolean => {
    let changed = false;
    for (let u = 0; u < 27; u++) {
      const cells = UNITS[u]!;
      for (let a = 0; a < 7; a++) {
        const ca = cand[cells[a]!]!;
        if (ca === 0 || POP[ca]! > 3) continue;
        for (let b = a + 1; b < 8; b++) {
          const cb = cand[cells[b]!]!;
          if (cb === 0 || POP[cb]! > 3) continue;
          const ab = ca | cb;
          if (POP[ab]! > 3) continue;
          for (let c = b + 1; c < 9; c++) {
            const cc = cand[cells[c]!]!;
            if (cc === 0 || POP[cc]! > 3) continue;
            const m = ab | cc;
            if (POP[m] !== 3) continue;
            for (let k = 0; k < 9; k++) {
              if (k === a || k === b || k === c) continue;
              const t = cells[k]!;
              if (cand[t]! & m) ((cand[t] = cand[t]! & ~m), (changed = true));
            }
          }
        }
      }
    }
    return changed;
  };

  const xwing = (): boolean => {
    let changed = false;
    const lines = new Int32Array(9);
    for (let d = 0; d < 9; d++) {
      const bit = 1 << d;
      for (const byRow of [true, false]) {
        for (let l = 0; l < 9; l++) {
          let m = 0;
          for (let k = 0; k < 9; k++) {
            const cell = byRow ? l * 9 + k : k * 9 + l;
            if (cand[cell]! & bit) m |= 1 << k;
          }
          lines[l] = m;
        }
        for (let l1 = 0; l1 < 8; l1++) {
          if (POP[lines[l1]!] !== 2) continue;
          for (let l2 = l1 + 1; l2 < 9; l2++) {
            if (lines[l2] !== lines[l1]) continue;
            for (let k = 0; k < 9; k++) {
              if (!(lines[l1]! & (1 << k))) continue;
              for (let l = 0; l < 9; l++) {
                if (l === l1 || l === l2) continue;
                const cell = byRow ? l * 9 + k : k * 9 + l;
                if (cand[cell]! & bit) ((cand[cell] = cand[cell]! & ~bit), (changed = true));
              }
            }
          }
        }
      }
    }
    return changed;
  };

  let rank = 1;
  for (;;) {
    singles();
    if (dead) return { solved: false, rank };
    if (empties === 0) return { solved: true, rank };
    if (maxRank < 2) return { solved: false, rank: 1 };
    if (locked() || nakedPairs()) {
      rank = Math.max(rank, 2);
      continue;
    }
    if (maxRank < 3) return { solved: false, rank: 2 };
    if (hiddenPairs() || nakedTriples() || xwing()) {
      rank = 3;
      continue;
    }
    return { solved: false, rank: 3 };
  }
}
