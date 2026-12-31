/** Pure move logic shared by index.ts (rules) and the Svelte surface (input). No data imports: the clue bank stays in generate.ts. */
import type { CwEntry, CwPuzzle, CwState } from './types';

export type CheckScope = 'cell' | 'word' | 'grid';
export type RevealScope = 'letter' | 'word';

const EMPTY = '.';

interface Layout {
  /** cells of each entry, parallel to puzzle.entries */
  cells: number[][];
  /** entry index covering a cell, per direction */
  at: [number[], number[]];
}
const layouts = new WeakMap<CwPuzzle, Layout>();

export function layout(p: CwPuzzle): Layout {
  let l = layouts.get(p);
  if (l) return l;
  const CELLS = p.solution.length;
  const at: [number[], number[]] = [new Array<number>(CELLS).fill(-1), new Array<number>(CELLS).fill(-1)];
  const cells = p.entries.map((e, i) => {
    const step = e.dir === 0 ? 1 : p.size;
    const list = Array.from({ length: e.len }, (_, k) => e.start + k * step);
    for (const c of list) (at[e.dir] as number[])[c] = i;
    return list;
  });
  l = { cells, at };
  layouts.set(p, l);
  return l;
}

export const entryCells = (p: CwPuzzle, i: number): number[] => layout(p).cells[i] as number[];
export const entryIndexAt = (p: CwPuzzle, cell: number, dir: 0 | 1): number => (layout(p).at[dir] as number[])[cell] ?? -1;
export const currentEntry = (p: CwPuzzle, s: CwState): number => entryIndexAt(p, s.sel, s.dir);
export const isBlock = (p: CwPuzzle, cell: number): boolean => p.solution[cell] === '#';

export function initialState(p: CwPuzzle): CwState {
  const first = [...p.solution].findIndex((c) => c !== '#');
  return {
    g: [...p.solution].map((c) => (c === '#' ? '#' : EMPTY)).join(''),
    f: EMPTY.repeat(p.solution.length),
    sel: first,
    dir: 0,
    moves: 0,
    hints: 0,
  };
}

export function validState(p: CwPuzzle, s: unknown): s is CwState {
  if (typeof s !== 'object' || s === null) return false;
  const o = s as Record<string, unknown>;
  const CELLS = p.solution.length;
  if (typeof o.g !== 'string' || o.g.length !== CELLS || !/^[a-z.#]+$/.test(o.g)) return false;
  if (typeof o.f !== 'string' || o.f.length !== CELLS || !/^[.rx]+$/.test(o.f)) return false;
  for (let i = 0; i < CELLS; i++) if ((o.g[i] === '#') !== (p.solution[i] === '#')) return false;
  if (!Number.isInteger(o.sel) || (o.sel as number) < 0 || (o.sel as number) >= CELLS || p.solution[o.sel as number] === '#') return false;
  if (o.dir !== 0 && o.dir !== 1) return false;
  for (const k of ['moves', 'hints'] as const) if (!Number.isInteger(o[k]) || (o[k] as number) < 0) return false;
  return true;
}

export const isComplete = (p: CwPuzzle, s: CwState): boolean => s.g === p.solution;

/** Letters that are in the grid and right, over the number of letter cells. */
export function progress(p: CwPuzzle, s: CwState): { right: number; total: number } {
  let right = 0;
  let total = 0;
  for (let i = 0; i < p.solution.length; i++) {
    if (p.solution[i] === '#') continue;
    total++;
    if (s.g[i] === p.solution[i]) right++;
  }
  return { right, total };
}

const setAt = (str: string, i: number, ch: string): string => str.slice(0, i) + ch + str.slice(i + 1);

/** First empty cell of entry `i` at or after position `from`, then (wrapping) from its start; -1 if it is full. */
function emptyIn(p: CwPuzzle, s: CwState, i: number, from: number): number {
  const cells = entryCells(p, i);
  for (let k = 0; k < cells.length; k++) {
    const c = cells[(from + k) % cells.length] as number;
    if (s.g[c] === EMPTY) return c;
  }
  return -1;
}

/** Jump to entry `i`: its first empty cell, or its first cell when it is full. */
export function selectEntry(p: CwPuzzle, s: CwState, i: number): CwState {
  const e = p.entries[i] as CwEntry;
  const c = emptyIn(p, s, i, 0);
  return { ...s, sel: c >= 0 ? c : e.start, dir: e.dir };
}

/** Previous (-1) or next (+1) clue, wrapping, across before down. */
export function stepClue(p: CwPuzzle, s: CwState, delta: 1 | -1): CwState {
  const n = p.entries.length;
  const cur = currentEntry(p, s);
  return selectEntry(p, s, (cur + delta + n) % n);
}

/** Tap a cell: select it; tapping the selected cell again switches direction. */
export function tapCell(p: CwPuzzle, s: CwState, cell: number): CwState {
  if (isBlock(p, cell)) return s;
  if (cell === s.sel) return { ...s, dir: s.dir === 0 ? 1 : 0 };
  return { ...s, sel: cell };
}

export const toggleDir = (s: CwState): CwState => ({ ...s, dir: s.dir === 0 ? 1 : 0 });

/** Arrow keys. The first press along the other axis only turns the cursor; then it moves over blocks to the next letter cell. */
export function arrow(p: CwPuzzle, s: CwState, dr: number, dc: number): CwState {
  const dir = dc !== 0 ? 0 : 1;
  if (s.dir !== dir) return { ...s, dir };
  const SIZE = p.size;
  let r = Math.floor(s.sel / SIZE) + dr;
  let c = (s.sel % SIZE) + dc;
  while (r >= 0 && r < SIZE && c >= 0 && c < SIZE) {
    if (!isBlock(p, r * SIZE + c)) return { ...s, sel: r * SIZE + c };
    r += dr;
    c += dc;
  }
  return s;
}

/**
 * After a letter. A keystroke that filled an empty cell goes to the entry's next empty cell, and hands over to the
 * next entry that still has an empty cell once this one is full. A keystroke that replaced a letter (a correction)
 * only steps to the next cell of the same entry, staying on the last one, so fixing two letters in a row stays put.
 */
function advance(p: CwPuzzle, s: CwState, filled: boolean): CwState {
  const cur = currentEntry(p, s);
  const cells = entryCells(p, cur);
  const here = cells.indexOf(s.sel);
  if (!filled) return here + 1 < cells.length ? { ...s, sel: cells[here + 1] as number } : s;
  const next = emptyIn(p, s, cur, here + 1);
  if (next >= 0) return { ...s, sel: next };
  const n = p.entries.length;
  for (let k = 1; k < n; k++) {
    const i = (cur + k) % n;
    if (emptyIn(p, s, i, 0) >= 0) return selectEntry(p, s, i);
  }
  return s; // the grid is full: stay put
}

/** A revealed cell is locked: typing there does not change it, and the cursor just steps on. */
export function typeLetter(p: CwPuzzle, s: CwState, ch: string): CwState {
  if (!/^[a-z]$/.test(ch) || isBlock(p, s.sel)) return s;
  if (s.f[s.sel] === 'r') return advance(p, s, false);
  const filled = s.g[s.sel] === EMPTY;
  const next: CwState = { ...s, g: setAt(s.g, s.sel, ch), f: setAt(s.f, s.sel, '.'), moves: s.moves + 1 };
  return advance(p, next, filled);
}

/** Where a keystroke left an entry, so the next Backspace can come back to the letter just typed. */
export interface Jump {
  /** the cell the letter went into */
  cell: number;
  dir: 0 | 1;
  /** where the cursor landed */
  at: number;
}

/** The jump a keystroke made out of its entry, or null when the cursor stayed in it (or nothing was typed). */
export function jumpOf(p: CwPuzzle, before: CwState, after: CwState): Jump | null {
  if (after.g === before.g || currentEntry(p, before) === currentEntry(p, after)) return null;
  return { cell: before.sel, dir: before.dir, at: after.sel };
}

/** Backspace right after a jump: back to the letter just typed, cleared unless it was revealed. Null when the cursor has moved on. */
export function undoJump(p: CwPuzzle, s: CwState, j: Jump | null): CwState | null {
  if (!j || s.sel !== j.at) return null;
  const back = { ...s, sel: j.cell, dir: j.dir };
  if (s.f[j.cell] === 'r') return back;
  return { ...back, g: setAt(s.g, j.cell, EMPTY), f: setAt(s.f, j.cell, '.') };
}

/** Clears the letter under the cursor; on an empty cell steps back one and clears that. Revealed cells stay. */
export function backspace(p: CwPuzzle, s: CwState): CwState {
  if (s.g[s.sel] !== EMPTY && s.f[s.sel] !== 'r') return { ...s, g: setAt(s.g, s.sel, EMPTY), f: setAt(s.f, s.sel, '.') };
  const cells = entryCells(p, currentEntry(p, s));
  const at = cells.indexOf(s.sel);
  if (at <= 0) return s;
  const prev = cells[at - 1] as number;
  if (s.f[prev] === 'r') return { ...s, sel: prev };
  return { ...s, sel: prev, g: setAt(s.g, prev, EMPTY), f: setAt(s.f, prev, '.') };
}

function scopeCells(p: CwPuzzle, s: CwState, scope: CheckScope | RevealScope): number[] {
  if (scope === 'cell' || scope === 'letter') return [s.sel];
  if (scope === 'word') return entryCells(p, currentEntry(p, s));
  return [...p.solution].flatMap((c, i) => (c === '#' ? [] : [i]));
}

/** Marks wrong letters. One hint per use, charged only when it looked at a letter. */
export function check(p: CwPuzzle, s: CwState, scope: CheckScope): { state: CwState; wrong: number; checked: number } {
  let f = s.f;
  let wrong = 0;
  let checked = 0;
  for (const c of scopeCells(p, s, scope)) {
    if (s.g[c] === EMPTY) continue;
    checked++;
    if (s.g[c] !== p.solution[c]) {
      wrong++;
      if (f[c] !== 'r') f = setAt(f, c, 'x');
    }
  }
  if (checked === 0) return { state: s, wrong: 0, checked: 0 };
  return { state: { ...s, f, hints: s.hints + 1 }, wrong, checked };
}

/** Fills in the letter or word and locks it. One hint per letter that was not already right. */
export function reveal(p: CwPuzzle, s: CwState, scope: RevealScope): { state: CwState; revealed: number } {
  let g = s.g;
  let f = s.f;
  let revealed = 0;
  for (const c of scopeCells(p, s, scope)) {
    if (g[c] === p.solution[c] && f[c] !== 'x') continue;
    g = setAt(g, c, p.solution[c] as string);
    f = setAt(f, c, 'r');
    revealed++;
  }
  if (revealed === 0) return { state: s, revealed: 0 };
  return { state: { ...s, g, f, hints: s.hints + revealed }, revealed };
}

/** Is every cell of the entry right? (for the "word done" flash) */
export const entryRight = (p: CwPuzzle, s: CwState, i: number): boolean => entryCells(p, i).every((c) => s.g[c] === p.solution[c]);
