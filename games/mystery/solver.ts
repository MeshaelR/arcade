/**
 * The logic of a case: clue semantics (three-valued, so a half-built grid can prune) and a counting solver.
 * A "solution" is, per clue category c (1..k) and suspect s, the value index val[c * n + s].
 * Pure, deterministic and bounded by a node budget.
 */
import type { Clue, Ref } from './types';

export interface Dims {
  n: number;
  /** Number of clue categories. */
  k: number;
  /** Category (1..k) that holds the times, or 0 when there is none. */
  time: number;
}

/** (k + 1) * n entries each; slot 0..n-1 (the suspect row) is unused. -1 = not assigned yet. */
export interface Assign {
  val: Int8Array;
  inv: Int8Array;
}

export function newAssign(d: Dims): Assign {
  return { val: new Int8Array((d.k + 1) * d.n).fill(-1), inv: new Int8Array((d.k + 1) * d.n).fill(-1) };
}

/** Build a full Assign from solution[c-1][s]. */
export function fromSolution(d: Dims, solution: number[][]): Assign {
  const a = newAssign(d);
  for (let c = 1; c <= d.k; c++) {
    for (let s = 0; s < d.n; s++) {
      const v = solution[c - 1]![s]!;
      a.val[c * d.n + s] = v;
      a.inv[c * d.n + v] = s;
    }
  }
  return a;
}

function person(d: Dims, st: Assign, r: Ref): number {
  const c = r >> 3;
  return c === 0 ? r & 7 : st.inv[c * d.n + (r & 7)]!;
}

/** 1 same person, 0 different, -1 not decided yet. */
function same(d: Dims, st: Assign, x: Ref, y: Ref): number {
  const px = person(d, st, x);
  const py = person(d, st, y);
  if (px >= 0 && py >= 0) return px === py ? 1 : 0;
  // one value is not placed yet: if the other person already holds some other value in that category, they differ
  if (px >= 0) return st.val[(y >> 3) * d.n + px]! !== -1 ? 0 : -1;
  if (py >= 0) return st.val[(x >> 3) * d.n + py]! !== -1 ? 0 : -1;
  return -1;
}

function timeOf(d: Dims, st: Assign, x: Ref): number {
  const c = x >> 3;
  if (c === d.time) return x & 7;
  const p = person(d, st, x);
  return p < 0 ? -1 : st.val[d.time * d.n + p]!;
}

/** 1 true, 0 false, -1 undecided (only while the assignment is partial). */
export function evalClue(d: Dims, cl: Clue, st: Assign): number {
  switch (cl.t) {
    case 'eq':
      return same(d, st, cl.a, cl.b);
    case 'ne': {
      const e = same(d, st, cl.a, cl.b);
      return e < 0 ? -1 : 1 - e;
    }
    case 'before': {
      const ta = timeOf(d, st, cl.a);
      const tb = timeOf(d, st, cl.b);
      return ta < 0 || tb < 0 ? -1 : ta < tb ? 1 : 0;
    }
    case 'gap': {
      const ta = timeOf(d, st, cl.a);
      const tb = timeOf(d, st, cl.b);
      return ta < 0 || tb < 0 ? -1 : tb - ta === cl.k ? 1 : 0;
    }
    case 'lt': {
      const ta = timeOf(d, st, cl.a);
      return ta < 0 ? -1 : ta < cl.k ? 1 : 0;
    }
    case 'gt': {
      const ta = timeOf(d, st, cl.a);
      return ta < 0 ? -1 : ta > cl.k ? 1 : 0;
    }
    case 'either': {
      const x = same(d, st, cl.a, cl.b);
      const y = same(d, st, cl.a, cl.c);
      return x === 1 || y === 1 ? 1 : x === 0 && y === 0 ? 0 : -1;
    }
    case 'nor': {
      const x = same(d, st, cl.a, cl.b);
      const y = same(d, st, cl.a, cl.c);
      return x === 1 || y === 1 ? 0 : x === 0 && y === 0 ? 1 : -1;
    }
  }
}

export interface SolveResult {
  count: number;
  solutions: Assign[];
  nodes: number;
  /** False when the node budget ran out before the search finished (the count is then a lower bound). */
  complete: boolean;
}

/**
 * Count solutions of `clues` up to `limit`. `exclude` (a full val array) is skipped, so
 * `solve(d, clues, 1, truth.val).count === 0` means "no solution besides the intended one".
 */
export function solve(d: Dims, clues: readonly Clue[], limit: number, exclude?: Int8Array, budget = 4_000_000): SolveResult {
  const { n, k } = d;
  const st = newAssign(d);
  const solutions: Assign[] = [];
  let nodes = 0;
  let complete = true;
  let count = 0;
  const cells = n * k;

  const consistent = (): boolean => {
    for (let i = 0; i < clues.length; i++) if (evalClue(d, clues[i]!, st) === 0) return false;
    return true;
  };

  const rec = (i: number): boolean => {
    // returns true to stop the whole search
    if (i === cells) {
      if (exclude) {
        let eq = true;
        for (let j = n; j < st.val.length; j++) if (st.val[j] !== exclude[j]) { eq = false; break; }
        if (eq) return false;
      }
      count++;
      solutions.push({ val: st.val.slice(), inv: st.inv.slice() });
      return count >= limit;
    }
    const s = (i / k) | 0;
    const c = (i % k) + 1;
    for (let v = 0; v < n; v++) {
      if (st.inv[c * n + v] !== -1) continue;
      if (++nodes > budget) {
        complete = false;
        return true;
      }
      st.val[c * n + s] = v;
      st.inv[c * n + v] = s;
      const stop = consistent() ? rec(i + 1) : false;
      st.val[c * n + s] = -1;
      st.inv[c * n + v] = -1;
      if (stop) return true;
    }
    return false;
  };
  rec(0);
  return { count, solutions, nodes, complete };
}

/** True when `cl` holds in a complete assignment. */
export function holds(d: Dims, cl: Clue, st: Assign): boolean {
  return evalClue(d, cl, st) === 1;
}
