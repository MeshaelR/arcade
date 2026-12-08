/**
 * Pure rules of the deduction board, shared by the UI and the tests.
 *
 * `marks` holds only what the player typed: '0' blank, '1' cross, '2' tick. The crosses a tick implies
 * (the rest of its row and column in that block) are derived, so removing or undoing a tick restores
 * the grid exactly and no snapshot is ever stored.
 */
import type { AlibiPuzzle, AlibiState } from './types';

export const UNDO_CAP = 120;
export const MAX_WRONG = 3;

export type Shown = 0 | 1 | 2;

export const blockCount = (p: AlibiPuzzle): number => p.cats.length;
export const cellIndex = (p: AlibiPuzzle, b: number, s: number, v: number): number => (b * p.n + s) * p.n + v;

export function freshState(p: AlibiPuzzle): AlibiState {
  return { marks: '0'.repeat(p.cats.length * p.n * p.n), undo: [], used: [], moves: 0, hints: 0, wrong: [], solved: false };
}

const raw = (st: AlibiState, i: number): number => st.marks.charCodeAt(i) - 48;

/** Is this cell crossed out only because of a tick in its row or column (no cross typed)? */
export function autoCrossed(p: AlibiPuzzle, st: AlibiState, b: number, s: number, v: number): boolean {
  if (raw(st, cellIndex(p, b, s, v)) !== 0) return false;
  for (let x = 0; x < p.n; x++) {
    if (x !== v && raw(st, cellIndex(p, b, s, x)) === 2) return true;
    if (x !== s && raw(st, cellIndex(p, b, x, v)) === 2) return true;
  }
  return false;
}

/** What the cell shows: 0 blank, 1 cross (typed or implied), 2 tick. */
export function shown(p: AlibiPuzzle, st: AlibiState, b: number, s: number, v: number): Shown {
  const r = raw(st, cellIndex(p, b, s, v));
  if (r === 2) return 2;
  if (r === 1) return 1;
  return autoCrossed(p, st, b, s, v) ? 1 : 0;
}

/** Two ticks in one row or column of a block: at least one of them is wrong. */
export function conflicts(p: AlibiPuzzle, st: AlibiState, b: number, s: number, v: number): boolean {
  if (raw(st, cellIndex(p, b, s, v)) !== 2) return false;
  for (let x = 0; x < p.n; x++) {
    if (x !== v && raw(st, cellIndex(p, b, s, x)) === 2) return true;
    if (x !== s && raw(st, cellIndex(p, b, x, v)) === 2) return true;
  }
  return false;
}

function setRaw(marks: string, i: number, v: number): string {
  return marks.slice(0, i) + String.fromCharCode(48 + v) + marks.slice(i + 1);
}

function pushUndo(st: AlibiState, entry: number[]): number[][] {
  const u = st.undo.concat([entry]);
  return u.length > UNDO_CAP ? u.slice(u.length - UNDO_CAP) : u;
}

/** Tap a cell: blank -> cross -> tick -> blank. A cell already crossed by a tick's row or column goes straight to tick. */
export function tapCell(p: AlibiPuzzle, st: AlibiState, b: number, s: number, v: number): AlibiState {
  const i = cellIndex(p, b, s, v);
  const prev = raw(st, i);
  const now = shown(p, st, b, s, v);
  const next = now === 0 ? 1 : now === 1 ? 2 : 0;
  return { ...st, marks: setRaw(st.marks, i, next), undo: pushUndo(st, [i * 3 + prev]), moves: st.moves + 1 };
}

/** Revert the latest tap or hint. */
export function undo(st: AlibiState): AlibiState {
  const last = st.undo[st.undo.length - 1];
  if (!last) return st;
  let marks = st.marks;
  for (let j = last.length - 1; j >= 0; j--) {
    const e = last[j]!;
    marks = setRaw(marks, Math.floor(e / 3), e % 3);
  }
  return { ...st, marks, undo: st.undo.slice(0, -1) };
}

/**
 * Has the board already settled this true cell: every other square in its row, or in its column, shows a cross?
 * A hint there would only confirm what the player has worked out. A true square that is itself crossed is a
 * mistake, never settled.
 */
function settled(p: AlibiPuzzle, st: AlibiState, b: number, s: number, v: number): boolean {
  if (shown(p, st, b, s, v) === 1) return false;
  let row = true;
  let col = true;
  for (let x = 0; x < p.n; x++) {
    if (x !== v && shown(p, st, b, s, x) !== 1) row = false;
    if (x !== s && shown(p, st, b, x, v) !== 1) col = false;
  }
  return row || col;
}

/**
 * The true cell to reveal: one the player has not ticked and has not already worked out, starting in block
 * `prefBlock` (the one they are working in) and wrapping round; if everything left is already worked out, the
 * first of those. Null when every true cell is ticked.
 */
export function nextHintCell(p: AlibiPuzzle, st: AlibiState, prefBlock = 0): { b: number; s: number; v: number } | null {
  const nb = blockCount(p);
  let fallback: { b: number; s: number; v: number } | null = null;
  for (let k = 0; k < nb; k++) {
    const b = (((prefBlock % nb) + nb) % nb + k) % nb;
    for (let s = 0; s < p.n; s++) {
      const v = p.solution[b]![s]!;
      if (raw(st, cellIndex(p, b, s, v)) === 2) continue;
      if (!settled(p, st, b, s, v)) return { b, s, v };
      fallback ??= { b, s, v };
    }
  }
  return fallback;
}

/** Reveal one true tick. A wrong tick sharing its row or column is turned into a cross. Counted in hints. */
export function useHint(p: AlibiPuzzle, st: AlibiState, prefBlock = 0): { state: AlibiState; cell: { b: number; s: number; v: number } } | null {
  const cell = nextHintCell(p, st, prefBlock);
  if (!cell) return null;
  let marks = st.marks;
  const entry: number[] = [];
  const set = (i: number, v: number) => {
    if (raw({ ...st, marks }, i) === v) return;
    entry.push(i * 3 + raw({ ...st, marks }, i));
    marks = setRaw(marks, i, v);
  };
  for (let x = 0; x < p.n; x++) {
    if (x !== cell.v && raw(st, cellIndex(p, cell.b, cell.s, x)) === 2) set(cellIndex(p, cell.b, cell.s, x), 1);
    if (x !== cell.s && raw(st, cellIndex(p, cell.b, x, cell.v)) === 2) set(cellIndex(p, cell.b, x, cell.v), 1);
  }
  set(cellIndex(p, cell.b, cell.s, cell.v), 2);
  return { state: { ...st, marks, undo: pushUndo(st, entry), hints: st.hints + 1 }, cell };
}

export function toggleUsed(st: AlibiState, clue: number): AlibiState {
  const used = st.used.includes(clue) ? st.used.filter((x) => x !== clue) : [...st.used, clue].sort((a, b) => a - b);
  return { ...st, used };
}

export function accuse(p: AlibiPuzzle, st: AlibiState, suspect: number): AlibiState {
  if (st.solved || st.wrong.length >= MAX_WRONG || st.wrong.includes(suspect)) return st;
  if (suspect === p.culprit) return { ...st, solved: true };
  return { ...st, wrong: [...st.wrong, suspect] };
}

export const closedUnsolved = (st: AlibiState): boolean => !st.solved && st.wrong.length >= MAX_WRONG;
export const ticks = (st: AlibiState): number => [...st.marks].filter((c) => c === '2').length;
export const strikesLeft = (st: AlibiState): number => MAX_WRONG - st.wrong.length;
