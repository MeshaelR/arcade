import { hashSeed, rng } from '../core/prng';
import type { Rng } from '../core/prng';
import type { GameLogic, ShareCtx } from '../core/types';
import { BLOCKED } from './blocklist';
import { DIRS, lineBetween } from './geometry';
import { meta } from './meta';
import { THEMES } from './themes';

/** One hidden word: upper case, from cell `start` to cell `end` (inclusive, a straight line). */
export interface Placement {
  word: string;
  start: number;
  end: number;
}

export interface WsPuzzle {
  seed: number;
  variant: string;
  theme: string;
  size: number;
  /** size * size upper-case letters, row by row. */
  grid: string;
  /** In display order (alphabetical). */
  words: Placement[];
}

export interface WsState {
  /** Indices into puzzle.words, in the order they were found. */
  found: number[];
  /** Selections submitted, right or wrong. */
  tries: number;
  hints: number;
}

interface Spec {
  size: number;
  count: number;
  dirs: readonly number[];
  /** Deal the directions out of a shuffled bag of `dirs`, so every one of them turns up in every grid. */
  bag?: boolean;
  /** False starts hidden among the filler: a listed word that breaks off before its last letter or two. */
  decoys?: number;
}

/** Mostly backwards and diagonal: right and down are one chance in fourteen each. */
const MEAN = [0, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7];

/** Easy: right and down. Normal: adds both diagonals. The rest use all eight directions. ('hard' is the retired 12 by 12.) */
export const SPECS: Readonly<Record<string, Spec>> = {
  easy: { size: 10, count: 8, dirs: [0, 1] },
  normal: { size: 12, count: 10, dirs: [0, 1, 2, 3] },
  hard: { size: 12, count: 12, dirs: [0, 1, 2, 3, 4, 5, 6, 7] },
  big: { size: 15, count: 18, dirs: [0, 1, 2, 3, 4, 5, 6, 7], bag: true, decoys: 6 },
  huge: { size: 18, count: 22, dirs: MEAN, bag: true, decoys: 14 },
  giant: { size: 20, count: 25, dirs: MEAN, bag: true, decoys: 26 },
};

/** Filler letter pool: roughly English letter frequencies, so the grid reads like text, not noise. */
const POOL = 'EEEEEEEEEEEEAAAAAAAAIIIIIIIOOOOOOONNNNNNRRRRRRTTTTTTLLLLSSSSUUUDDDGGBBCCMMPPFFHHVWYKJXQZ';

/** Every occurrence of a word from `listed` (and of every blocked word) in the grid, in all 8 directions. */
export interface Hit {
  word: string;
  /** First and last cell, ordered so that a palindrome read both ways is one hit. */
  a: number;
  b: number;
  blocked: boolean;
}

export function findHits(grid: readonly string[], size: number, listed: ReadonlySet<string>): Hit[] {
  const hits: Hit[] = [];
  const seen = new Set<string>();
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      for (const [dr, dc] of DIRS) {
        let s = '';
        for (let k = 0; ; k++) {
          const rr = r + dr * k;
          const cc = c + dc * k;
          if (rr < 0 || rr >= size || cc < 0 || cc >= size) break;
          s += grid[rr * size + cc];
          if (k < 2) continue;
          const l = s.toLowerCase();
          const blocked = BLOCKED.has(l);
          if (!blocked && !listed.has(l)) continue;
          const x = r * size + c;
          const y = rr * size + cc;
          const key = `${l}:${Math.min(x, y)}:${Math.max(x, y)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          hits.push({ word: l, a: Math.min(x, y), b: Math.max(x, y), blocked });
        }
      }
    }
  }
  return hits;
}

function place(r: Rng, words: readonly string[], spec: Spec): { cells: string[]; mask: boolean[]; placed: Placement[] } | null {
  const { size } = spec;
  const cells: string[] = new Array<string>(size * size).fill('');
  const mask: boolean[] = new Array<boolean>(size * size).fill(false);
  const placed: Placement[] = [];
  let bag: number[] = [];
  for (const w of words) {
    const W = w.toUpperCase();
    const options: [number, number, number][] = [];
    const fits = (d: number, row: number, col: number): boolean => {
      const [dr, dc] = DIRS[d]!;
      const er = row + dr * (W.length - 1);
      const ec = col + dc * (W.length - 1);
      if (er < 0 || er >= size || ec < 0 || ec >= size) return false;
      for (let k = 0; k < W.length; k++) {
        const have = cells[(row + dr * k) * size + col + dc * k]!;
        if (have !== '' && have !== W[k]) return false;
      }
      return true;
    };
    let chosen: [number, number, number] | null = null;
    if (spec.bag && bag.length === 0) bag = r.shuffle(spec.dirs);
    const dealt = spec.bag ? bag.pop()! : -1;
    for (let t = 0; t < 120 && !chosen; t++) {
      const d = dealt >= 0 ? dealt : r.pick(spec.dirs);
      const row = r.int(size);
      const col = r.int(size);
      if (fits(d, row, col)) chosen = [d, row, col];
    }
    if (!chosen) {
      for (const d of spec.dirs) for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) if (fits(d, row, col)) options.push([d, row, col]);
      if (options.length === 0) return null;
      chosen = r.pick(options);
    }
    const [d, row, col] = chosen;
    const [dr, dc] = DIRS[d]!;
    for (let k = 0; k < W.length; k++) {
      const i = (row + dr * k) * size + col + dc * k;
      cells[i] = W[k]!;
      mask[i] = true;
    }
    placed.push({ word: W, start: row * size + col, end: (row + dr * (W.length - 1)) * size + col + dc * (W.length - 1) });
  }
  return { cells, mask, placed };
}

/** Write false starts into the empty cells. They are filler like any other: a later re-roll may change them. */
function addDecoys(r: Rng, words: readonly string[], spec: Spec, cells: string[]): void {
  const { size } = spec;
  const long = words.filter((w) => w.length >= 5);
  if (long.length === 0) return;
  for (let n = 0; n < (spec.decoys ?? 0); n++) {
    const w = r.pick(long).toUpperCase();
    const part = w.slice(0, w.length - 1 - r.int(2));
    for (let t = 0; t < 40; t++) {
      const [dr, dc] = DIRS[r.int(DIRS.length)]!;
      const row = r.int(size);
      const col = r.int(size);
      const er = row + dr * (part.length - 1);
      const ec = col + dc * (part.length - 1);
      if (er < 0 || er >= size || ec < 0 || ec >= size) continue;
      const line = Array.from(part, (_, k) => (row + dr * k) * size + col + dc * k);
      // it may lean on one letter already there, not lie along a word
      if (line.some((i, k) => cells[i] !== '' && cells[i] !== part[k]) || line.filter((i) => cells[i] !== '').length > 1) continue;
      line.forEach((i, k) => (cells[i] = part[k]!));
      break;
    }
  }
}

/** One full attempt: place, fill, then re-roll filler cells until nothing unwanted is left. Null = start over. */
function attempt(r: Rng, words: readonly string[], spec: Spec): { grid: string[]; placed: Placement[] } | null {
  const p = place(r, words, spec);
  if (!p) return null;
  const { cells, mask, placed } = p;
  const listed = new Set(words);
  const owned = new Set(placed.map((x) => `${x.word.toLowerCase()}:${Math.min(x.start, x.end)}:${Math.max(x.start, x.end)}`));
  if (spec.decoys) addDecoys(r, words, spec, cells);
  for (let i = 0; i < cells.length; i++) if (cells[i] === '') cells[i] = POOL[r.int(POOL.length)]!;
  for (let round = 0; round < 60; round++) {
    const bad = findHits(cells, spec.size, listed).filter((h) => h.blocked || !owned.has(`${h.word}:${h.a}:${h.b}`));
    if (bad.length === 0) return { grid: cells, placed };
    for (const h of bad) {
      const line = lineBetween(spec.size, h.a, h.b)!.filter((i) => !mask[i]);
      if (line.length === 0) return null; // the words themselves form it: place again
      const i = r.pick(line);
      let ch = cells[i]!;
      while (ch === cells[i]) ch = POOL[r.int(POOL.length)]!;
      cells[i] = ch;
    }
  }
  return null;
}

function generate(seed: number, variant: string): WsPuzzle {
  const spec = SPECS[variant] ?? SPECS.normal!;
  const r = rng(hashSeed(`wordsearch:${seed}:${variant}`));
  const theme = r.pick(THEMES);
  const words = r.shuffle(theme.words).slice(0, spec.count);
  for (let tries = 0; tries < 400; tries++) {
    // longest first, so the long words get the room
    const order = words.slice().sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
    const got = attempt(r, order, spec);
    if (!got) continue;
    return {
      seed,
      variant,
      theme: theme.name,
      size: spec.size,
      grid: got.grid.join(''),
      words: got.placed.slice().sort((a, b) => (a.word < b.word ? -1 : 1)),
    };
  }
  throw new Error(`wordsearch: no valid grid for seed ${seed} (${variant})`);
}

/** The index of the word whose two end cells are exactly these (either way round), or -1. */
export function wordAt(p: WsPuzzle, cells: readonly number[]): number {
  if (cells.length < 2) return -1;
  const a = cells[0]!;
  const b = cells[cells.length - 1]!;
  return p.words.findIndex((w) => (w.start === a && w.end === b) || (w.start === b && w.end === a));
}

export const cellsOf = (p: WsPuzzle, i: number): number[] => lineBetween(p.size, p.words[i]!.start, p.words[i]!.end)!;

const fmt = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 100000;

const logic: GameLogic<WsPuzzle, WsState> = {
  ...meta,
  genVersion: 2,
  generate,
  initialState: () => ({ found: [], tries: 0, hints: 0 }),
  validate(p, s): s is WsState {
    if (typeof s !== 'object' || s === null) return false;
    const o = s as Partial<WsState>;
    if (!Array.isArray(o.found) || !isCount(o.tries) || !isCount(o.hints)) return false;
    const seen = new Set<number>();
    for (const i of o.found) {
      if (!Number.isInteger(i) || i < 0 || i >= p.words.length || seen.has(i)) return false;
      seen.add(i);
    }
    return true;
  },
  isComplete: (p, s) => s.found.length >= p.words.length,
  score: (p, s) => ({ solved: s.found.length >= p.words.length, moves: s.tries, hints: s.hints }),
  share(p, s, ctx: ShareCtx) {
    const total = p.words.length;
    const squares = '🟩'.repeat(s.found.length) + '⬜'.repeat(total - s.found.length);
    const hints = s.hints === 0 ? 'no hints' : s.hints === 1 ? '1 hint' : `${s.hints} hints`;
    return `${p.theme}\n${squares}\n${s.found.length}/${total} in ${fmt(ctx.timeMs)} · ${hints}`;
  },
  summary: (p, s) => `${s.found.length}/${p.words.length}`,
};

export default logic;
