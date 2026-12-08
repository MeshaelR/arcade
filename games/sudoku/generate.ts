/**
 * Puzzle generator: a seeded solved grid, then 180-degree-symmetric removal while the puzzle stays
 * solvable by the grade's techniques (easy, medium, hard; medium and hard stop the moment they need them), or minimal
 * (expert); the puzzle is graded and retried with deterministically derived seeds until the grade matches. Bounded: no clocks, no Math.random.
 */
import { hashSeed, rng } from '../core/prng';
import { logicSolve, search } from './engine';

export interface SudokuPuzzle {
  seed: number;
  variant: string;
  /** 81 chars, '0' = blank. 180-degree symmetric. */
  givens: string;
  /** 81 chars, the unique solution. */
  solution: string;
  /** 0 = the first attempt matched; otherwise how many retries it took. */
  retries: number;
  /** True when no attempt matched the grade within the bound and the closest was kept. */
  fallback: boolean;
}

export const MAX_ATTEMPTS = 400;
/** Expert counts as "near-minimal" at or below this many givens even when hard techniques suffice. */
export const NEAR_MINIMAL = 24;

type Grade = 'easy' | 'medium' | 'hard' | 'expert';
const RANK: Record<string, number> = { easy: 1, medium: 2, hard: 3 };

/** What a puzzle needs from a human: the cheapest technique ladder that solves it, else 'expert'. */
export function gradeOf(givens: ArrayLike<number>): Grade {
  const r = logicSolve(givens, 3);
  if (!r.solved) return 'expert';
  return r.rank === 1 ? 'easy' : r.rank === 2 ? 'medium' : 'hard';
}

/** Does this puzzle count as the variant? (expert: beyond the hard techniques, or near-minimal.) */
export function fitsVariant(givens: ArrayLike<number>, variant: string): boolean {
  const r = logicSolve(givens, 3);
  if (variant === 'expert') {
    let n = 0;
    for (let i = 0; i < 81; i++) if ((givens[i] ?? 0) !== 0) n++;
    return !r.solved || n <= NEAR_MINIMAL;
  }
  return r.solved && r.rank === RANK[variant];
}

function attempt(seedK: number, variant: string): { givens: Uint8Array; solution: Uint8Array } {
  const R = rng(seedK);
  const full = search(new Uint8Array(81), 1, R).solution!;
  const g = full.slice();
  const order = R.shuffle(Array.from({ length: 41 }, (_, i) => i));
  const maxRank = RANK[variant] ?? 0;
  if (variant === 'easy') {
    // Remove while singles alone still solve it, keeping a comfortable number of givens.
    let count = 81;
    const floor = 36 + R.int(5);
    for (const i of order) {
      const j = 80 - i;
      const n = i === j ? 1 : 2;
      if (count - n < floor) continue;
      const a = g[i]!;
      const b = g[j]!;
      g[i] = 0;
      g[j] = 0;
      if (logicSolve(g, 1).solved) count -= n;
      else {
        g[i] = a;
        g[j] = b;
      }
    }
    return { givens: g, solution: full };
  }
  if (maxRank) {
    // Medium, hard: remove pairs while this grade's techniques still solve the puzzle, and stop at the first
    // state that needs this grade's techniques (the solver always takes the cheapest technique that works, so a
    // solve that used rank R is one the lower ranks alone cannot finish).
    // While plenty of givens remain, sweep in random order; below LOOKAHEAD givens look at every
    // remaining pair at each step and take a hit if there is one. A pair that cannot go now never can.
    const LOOKAHEAD = 36;
    const take = (i: number, on: boolean): void => {
      g[i] = on ? 0 : full[i]!;
      g[80 - i] = on ? 0 : full[80 - i]!;
    };
    let live = order;
    let count = 81;
    while (live.length) {
      if (count > LOOKAHEAD) {
        const i = live[0]!;
        live = live.slice(1);
        take(i, true);
        const r = logicSolve(g, maxRank);
        if (!r.solved) take(i, false);
        else {
          count -= i === 40 ? 1 : 2;
          if (r.rank === maxRank) break;
        }
        continue;
      }
      const valid: number[] = [];
      let hit = false;
      for (const i of live) {
        take(i, true);
        const r = logicSolve(g, maxRank);
        if (r.solved) {
          if (r.rank === maxRank) {
            hit = true;
            break;
          }
          valid.push(i);
        }
        take(i, false);
      }
      if (hit || valid.length === 0) break;
      take(valid[0]!, true);
      count -= valid[0] === 40 ? 1 : 2;
      live = valid.slice(1);
    }
    return { givens: g, solution: full };
  }
  // Expert: strip to a minimal (still unique) puzzle.
  for (const i of order) {
    const j = 80 - i;
    const a = g[i]!;
    const b = g[j]!;
    g[i] = 0;
    g[j] = 0;
    if (search(g, 2).count !== 1) {
      g[i] = a;
      g[j] = b;
    }
  }
  return { givens: g, solution: full };
}

const str = (a: ArrayLike<number>): string => {
  let s = '';
  for (let i = 0; i < 81; i++) s += String(a[i] ?? 0);
  return s;
};

/** Uncached generation: a pure function of (seed, variant). */
export function buildPuzzle(seed: number, variant: string): SudokuPuzzle {
  const v = variant in RANK || variant === 'expert' ? variant : 'medium';
  let best: { givens: Uint8Array; solution: Uint8Array; distance: number; k: number } | null = null;
  let chosen: { givens: Uint8Array; solution: Uint8Array } | null = null;
  let retries = 0;
  for (let k = 0; k < MAX_ATTEMPTS; k++) {
    // The variant is mixed into every attempt, the first included, so one seed never yields the same solved grid in two variants.
    const s = hashSeed(`sudoku|${v}|${seed >>> 0}|${k}`);
    const a = attempt(s, v);
    if (fitsVariant(a.givens, v)) {
      chosen = a;
      retries = k;
      break;
    }
    // closest grade so far, for the (never expected) case that no attempt fits
    const r = logicSolve(a.givens, 3);
    const got = r.solved ? r.rank : 4;
    const want = v === 'expert' ? 4 : RANK[v]!;
    const distance = Math.abs(got - want);
    if (!best || distance < best.distance) best = { ...a, distance, k };
  }
  const fallback = !chosen;
  const pick = chosen ?? best!;
  if (fallback) retries = best!.k;
  return { seed, variant: v, givens: str(pick.givens), solution: str(pick.solution), retries, fallback };
}

// The shell may ask for the same puzzle more than once (open, restart, result sheet); a few are kept.
// Puzzles are never mutated, so sharing one object is safe.
const CACHE = new Map<string, SudokuPuzzle>();

export function generatePuzzle(seed: number, variant: string): SudokuPuzzle {
  const key = `${variant}:${seed}`;
  const hit = CACHE.get(key);
  if (hit) return hit;
  const puzzle = buildPuzzle(seed, variant);
  if (CACHE.size >= 16) CACHE.delete(CACHE.keys().next().value as string);
  CACHE.set(key, puzzle);
  return puzzle;
}
