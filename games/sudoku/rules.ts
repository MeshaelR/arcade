/**
 * Sudoku game state and the rules that change it. Pure functions: every move returns a NEW state
 * (or the same object when the move is a no-op). Notes are 9-bit masks; undo is a short list of
 * packed prior cell values, never board snapshots.
 */
import { PEERS, popcount } from './engine';
import type { SudokuPuzzle } from './generate';

export interface SudokuState {
  /** 81 chars: the player's digit per cell, '0' = empty (givens stay '0' here). */
  g: string;
  /** Pencil marks: 9-bit mask per cell. */
  n: number[];
  /** Undo stack, newest last. Each move = packed prior values, `cell | digit << 7 | notes << 11`. */
  u: number[][];
  /** Digits placed by the player (hints do not count). */
  m: number;
  /** Hints used. */
  h: number;
  /** Wrong entries made while "show mistakes" was on. Reported with the hints. */
  x: number;
  /** Show mistakes: wrong digits are drawn red. */
  sm: boolean;
}

export const UNDO_CAP = 40;

const pack = (cell: number, digit: number, notes: number): number => cell | (digit << 7) | (notes << 11);

export function initialState(_p: SudokuPuzzle): SudokuState {
  return { g: '0'.repeat(81), n: new Array<number>(81).fill(0), u: [], m: 0, h: 0, x: 0, sm: false };
}

/** The digit shown in a cell: the given, else the player's, else 0. */
export function digitAt(p: SudokuPuzzle, s: SudokuState, i: number): number {
  const gv = p.givens.charCodeAt(i) - 48;
  return gv || s.g.charCodeAt(i) - 48;
}
export const isGiven = (p: SudokuPuzzle, i: number): boolean => p.givens.charCodeAt(i) !== 48;
export const isWrong = (p: SudokuPuzzle, s: SudokuState, i: number): boolean => {
  const d = s.g.charCodeAt(i) - 48;
  return d !== 0 && d !== p.solution.charCodeAt(i) - 48;
};

const setChar = (str: string, i: number, d: number): string => str.slice(0, i) + String.fromCharCode(48 + d) + str.slice(i + 1);

function commit(s: SudokuState, g: string, n: number[], prior: number[], extra: Partial<SudokuState>): SudokuState {
  const u = [...s.u, prior];
  if (u.length > UNDO_CAP) u.shift();
  return { ...s, ...extra, g, n, u };
}

/** Put digit d (1-9) in cell i; clears d from the notes of the cell's peers. */
export function placeDigit(p: SudokuPuzzle, s: SudokuState, i: number, d: number, hint = false): SudokuState {
  if (isGiven(p, i) || d < 1 || d > 9) return s;
  if (s.g.charCodeAt(i) - 48 === d) return s;
  const n = s.n.slice();
  const prior = [pack(i, s.g.charCodeAt(i) - 48, n[i]!)];
  n[i] = 0;
  const bit = 1 << (d - 1);
  for (const q of PEERS[i]!) {
    if (n[q]! & bit) {
      prior.push(pack(q, s.g.charCodeAt(q) - 48, n[q]!));
      n[q] = n[q]! & ~bit;
    }
  }
  const wrong = d !== p.solution.charCodeAt(i) - 48;
  const extra: Partial<SudokuState> = hint ? { h: s.h + 1 } : { m: s.m + 1, x: s.x + (s.sm && wrong ? 1 : 0) };
  return commit(s, setChar(s.g, i, d), n, prior, extra);
}

/** Toggle a pencil mark. Only on empty, non-given cells. */
export function toggleNote(p: SudokuPuzzle, s: SudokuState, i: number, d: number): SudokuState {
  if (isGiven(p, i) || s.g.charCodeAt(i) !== 48 || d < 1 || d > 9) return s;
  const n = s.n.slice();
  const prior = [pack(i, 0, n[i]!)];
  n[i] = n[i]! ^ (1 << (d - 1));
  return commit(s, s.g, n, prior, {});
}

/** Clear the player's digit, or else the pencil marks. */
export function erase(p: SudokuPuzzle, s: SudokuState, i: number): SudokuState {
  if (isGiven(p, i)) return s;
  const cur = s.g.charCodeAt(i) - 48;
  if (cur === 0 && s.n[i] === 0) return s;
  const n = s.n.slice();
  const prior = [pack(i, cur, n[i]!)];
  n[i] = 0;
  return commit(s, cur ? setChar(s.g, i, 0) : s.g, n, prior, {});
}

export function undo(s: SudokuState): SudokuState {
  const last = s.u[s.u.length - 1];
  if (!last) return s;
  let g = s.g;
  const n = s.n.slice();
  for (const v of last) {
    const cell = v & 127;
    g = setChar(g, cell, (v >> 7) & 15);
    n[cell] = v >> 11;
  }
  return { ...s, g, n, u: s.u.slice(0, -1) };
}

export function toggleMistakes(s: SudokuState): SudokuState {
  return { ...s, sm: !s.sm };
}

/**
 * Player cells whose digit repeats in their row, column or box (1 = clash). This is rule-breaking made
 * visible, not the answer: it reads only the digits on the board, never the solution.
 */
export function clashes(p: SudokuPuzzle, s: SudokuState): Uint8Array {
  const out = new Uint8Array(81);
  for (let i = 0; i < 81; i++) {
    if (isGiven(p, i)) continue;
    const d = s.g.charCodeAt(i) - 48;
    if (!d) continue;
    for (const q of PEERS[i]!) {
      if (digitAt(p, s, q) === d) {
        out[i] = 1;
        break;
      }
    }
  }
  return out;
}

/** Cells that are not yet right: empty, or holding a wrong digit. */
export const isOpen = (p: SudokuPuzzle, s: SudokuState, i: number): boolean => !isGiven(p, i) && s.g.charCodeAt(i) !== p.solution.charCodeAt(i);

/**
 * Which cell a hint fills: the selected one when it is still open, else the open cell with the fewest
 * possible digits (the most natural next step), ties to the lowest index. -1 when nothing is open.
 */
export function hintCell(p: SudokuPuzzle, s: SudokuState, selected: number): number {
  if (selected >= 0 && isOpen(p, s, selected)) return selected;
  const used = new Int32Array(27);
  for (let i = 0; i < 81; i++) {
    // only digits that are right constrain the choice, so a wrong entry cannot mislead it
    const ok = isGiven(p, i) || s.g.charCodeAt(i) === p.solution.charCodeAt(i);
    const d = ok ? digitAt(p, s, i) : 0;
    if (!d) continue;
    const row = (i / 9) | 0;
    const col = i % 9;
    const bit = 1 << (d - 1);
    used[row]! |= bit;
    used[9 + col]! |= bit;
    used[18 + 3 * ((row / 3) | 0) + ((col / 3) | 0)]! |= bit;
  }
  let best = -1;
  let bestN = 10;
  for (let i = 0; i < 81; i++) {
    if (!isOpen(p, s, i)) continue;
    const row = (i / 9) | 0;
    const col = i % 9;
    const box = 3 * ((row / 3) | 0) + ((col / 3) | 0);
    const n = 9 - popcount(used[row]! | used[9 + col]! | used[18 + box]!);
    if (n < bestN) {
      bestN = n;
      best = i;
    }
  }
  return best;
}

/** Fill one cell with its right digit. Returns the same state when the puzzle has nothing open. */
export function applyHint(p: SudokuPuzzle, s: SudokuState, selected: number): SudokuState {
  const i = hintCell(p, s, selected);
  return i < 0 ? s : placeDigit(p, s, i, p.solution.charCodeAt(i) - 48, true);
}

export function isComplete(p: SudokuPuzzle, s: SudokuState): boolean {
  for (let i = 0; i < 81; i++) if (!isGiven(p, i) && s.g.charCodeAt(i) !== p.solution.charCodeAt(i)) return false;
  return true;
}

/** How many of each digit 1-9 are on the board (right or wrong). */
export function digitCounts(p: SudokuPuzzle, s: SudokuState): number[] {
  const c = new Array<number>(9).fill(0);
  for (let i = 0; i < 81; i++) {
    const d = digitAt(p, s, i);
    if (d) c[d - 1]!++;
  }
  return c;
}

const int = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

/** True when `x` (read from a save) has this shape and agrees with the puzzle's givens. */
export function validState(p: SudokuPuzzle, x: unknown): x is SudokuState {
  if (typeof x !== 'object' || x === null) return false;
  const s = x as Record<string, unknown>;
  if (typeof s.g !== 'string' || !/^[0-9]{81}$/.test(s.g)) return false;
  for (let i = 0; i < 81; i++) if (isGiven(p, i) && s.g.charCodeAt(i) !== 48) return false;
  if (!Array.isArray(s.n) || s.n.length !== 81 || !s.n.every((v) => int(v, 0, 511))) return false;
  if (!Array.isArray(s.u) || s.u.length > UNDO_CAP) return false;
  for (const mv of s.u as unknown[]) {
    if (!Array.isArray(mv) || mv.length === 0 || mv.length > 21) return false;
    for (const v of mv as unknown[]) if (!int(v, 0, 0xfffff) || ((v as number) & 127) > 80 || (((v as number) >> 7) & 15) > 9) return false;
  }
  return int(s.m, 0, 1e6) && int(s.h, 0, 1e6) && int(s.x, 0, 1e6) && typeof s.sm === 'boolean';
}
