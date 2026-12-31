import { hashSeed, rng } from '../core/prng';
import type { Rng } from '../core/prng';
import bank from './clues.json' with { type: 'json' };
import longBank from './clues-long.json' with { type: 'json' };
import { MAXI, MIDI, PATTERNS, PRIMARY, numbering, slotsOf } from './grid';
import type { Slot } from './grid';
import type { CwEntry, CwPuzzle } from './types';

/** The fill list is exactly the keys of the clue bank, so a word without a clue can never appear in a grid. */
const BANK = bank as unknown as Record<string, [string, string]>;
/** The bigger grids also draw on words of six and seven letters. The mini never sees them, so its puzzles stay as they were. */
const LONG = longBank as unknown as Record<string, [string, string]>;

/** Search budget of one fill attempt (nodes) and candidates tried per slot. Changing either changes output: bump genVersion. */
const NODE_LIMIT = 300;
const TRY_PER_SLOT = 40;
/** Attempts that use only PRIMARY patterns before EXTENDED ones join the rotation. */
const PRIMARY_ONLY_ATTEMPTS = 60;
const MAX_ATTEMPTS = 400;

interface Index {
  byLen: Record<number, string[]>;
  /** pos[len][position][letter] -> indexes into byLen[len] */
  pos: Record<number, Record<string, number[]>[]>;
}

const cached: { short?: Index; long?: Index } = {};
function index(long: boolean): Index {
  const hit = cached[long ? 'long' : 'short'];
  if (hit) return hit;
  const words = [...Object.keys(BANK), ...(long ? Object.keys(LONG) : [])].sort();
  const byLen: Record<number, string[]> = long ? { 3: [], 4: [], 5: [], 6: [], 7: [] } : { 3: [], 4: [], 5: [] };
  for (const w of words) byLen[w.length]?.push(w);
  const pos: Index['pos'] = {};
  for (const n of Object.keys(byLen).map(Number)) {
    const tables: Record<string, number[]>[] = Array.from({ length: n }, () => ({}));
    (byLen[n] as string[]).forEach((w, i) => {
      for (let p = 0; p < n; p++) ((tables[p] as Record<string, number[]>)[w[p] as string] ??= []).push(i);
    });
    pos[n] = tables;
  }
  return (cached[long ? 'long' : 'short'] = { byLen, pos });
}

export const bankSize = (): number => Object.keys(BANK).length;
export const clueOf = (word: string): [string, string] | undefined => BANK[word] ?? LONG[word];
export const longBankSize = (): number => Object.keys(LONG).length;

const SUFFIXES = ['s', 'es', 'd', 'ed', 'r', 'er', 'y'];

/** Is one word the other plus a plain suffix (eat/eater, rule/rules)? Such a pair reads as a construction error. */
export function sameRoot(a: string, b: string): boolean {
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  return l.length > s.length && l.startsWith(s) && SUFFIXES.includes(l.slice(s.length));
}

/** Backtracking fill: most-constrained slot first, candidates from the letter-position index. Returns the letters (and blocks) or null. */
function fill(pattern: string, slots: Slot[], r: Rng, memo: Map<string, string[]>, long = false): string | null {
  const { byLen, pos } = index(long);
  const grid: string[] = [...pattern].map((c) => (c === '#' ? '#' : ''));
  const used = new Set<string>();
  const done = new Array<boolean>(slots.length).fill(false);
  let nodes = 0;

  /** Words fitting the slot's current letters; memoised per letter pattern ("3:a.e"), so shared across attempts. */
  const cands = (s: Slot): string[] => {
    let key = `${s.len}:`;
    for (const c of s.cells) key += grid[c] || '.';
    const hit = memo.get(key);
    if (hit) return hit;
    const list = byLen[s.len] as string[];
    let best: number[] | null = null;
    const fixed: number[] = [];
    s.cells.forEach((c, p) => {
      const ch = grid[c];
      if (!ch) return;
      fixed.push(p);
      const l2 = (pos[s.len] as Record<string, number[]>[])[p]?.[ch] ?? [];
      if (!best || l2.length < best.length) best = l2;
    });
    let out: string[];
    if (!best) out = list;
    else {
      out = [];
      for (const i of best as number[]) {
        const w = list[i] as string;
        if (fixed.every((p) => w[p] === grid[s.cells[p] as number])) out.push(w);
      }
    }
    memo.set(key, out);
    return out;
  };

  const rec = (): boolean => {
    if (++nodes > NODE_LIMIT) return false;
    let bestI = -1;
    let bestC: string[] | null = null;
    for (let i = 0; i < slots.length; i++) {
      if (done[i]) continue;
      const c = cands(slots[i] as Slot);
      if (c.length === 0) return false;
      if (!bestC || c.length < bestC.length) {
        bestI = i;
        bestC = c;
      }
    }
    if (bestI < 0 || !bestC) return true;
    const slot = slots[bestI] as Slot;
    const options = r.shuffle(bestC.filter((w) => !used.has(w) && ![...used].some((u) => sameRoot(u, w)))).slice(0, TRY_PER_SLOT);
    done[bestI] = true;
    for (const w of options) {
      const prev = slot.cells.map((c) => grid[c] as string);
      slot.cells.forEach((c, p) => (grid[c] = w[p] as string));
      used.add(w);
      if (rec()) return true;
      used.delete(w);
      slot.cells.forEach((c, p) => (grid[c] = prev[p] as string));
    }
    done[bestI] = false;
    return false;
  };

  return rec() ? grid.join('') : null;
}

/** Fill a grid for `seed`: first pattern by seed, then the next patterns, then a derived seed, and so on. Never fails in practice. */
export function fillGrid(seed: number): { pattern: number; solution: string } {
  const memo = new Map<string, string[]>();
  const slotCache = new Map<number, Slot[]>();
  const start = rng(hashSeed(`${seed}:start`)).int(PRIMARY.length);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const r = rng(hashSeed(`${seed}#${attempt}`));
    const pool = attempt < PRIMARY_ONLY_ATTEMPTS ? PRIMARY.length : PATTERNS.length;
    for (let k = 0; k < pool; k++) {
      const pi = (start + k) % pool;
      let slots = slotCache.get(pi);
      if (!slots) slotCache.set(pi, (slots = slotsOf(PATTERNS[pi] as string)));
      const solution = fill(PATTERNS[pi] as string, slots, r, memo);
      if (solution) return { pattern: pi, solution };
    }
  }
  throw new Error(`crossword: no fill for seed ${seed}`);
}

/** The bigger levels: their patterns, and out of ten clues how many are the trickier of the word's two. */
const BIG: Record<string, { size: number; patterns: readonly string[]; sly: number }> = {
  midi: { size: 7, patterns: MIDI, sly: 6 },
  maxi: { size: 9, patterns: MAXI, sly: 10 },
};

function fillBig(seed: number, variant: string, patterns: readonly string[]): { pattern: number; solution: string } {
  const memo = new Map<string, string[]>();
  const slots = patterns.map((p) => slotsOf(p));
  const start = rng(hashSeed(`${variant}:${seed}:start`)).int(patterns.length);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const r = rng(hashSeed(`${variant}:${seed}#${attempt}`));
    // a stubborn pattern gets a fair number of goes before the next one steps in, or the easy ones would crowd it out
    const pattern = (start + Math.floor(attempt / 12)) % patterns.length;
    const solution = fill(patterns[pattern] as string, slots[pattern] as Slot[], r, memo, true);
    if (solution) return { pattern, solution };
  }
  throw new Error(`crossword: no ${variant} fill for seed ${seed}`);
}

export function generate(seed: number, variant: string): CwPuzzle {
  const big = BIG[variant];
  const { pattern, solution } = big ? fillBig(seed, variant, big.patterns) : fillGrid(seed);
  const slots = slotsOf((big ? big.patterns : PATTERNS)[pattern] as string);
  const nums = numbering(slots, solution.length);
  // Clues are chosen from their own stream, so a clue-bank edit never moves the grid.
  const pick = rng(hashSeed(`${seed}:clues`));
  const byStart = (a: Slot, b: Slot) => a.start - b.start;
  const across = slots.filter((s) => s.dir === 0).sort(byStart);
  const down = slots.filter((s) => s.dir === 1).sort(byStart);
  const entries: CwEntry[] = [...across, ...down].map((s) => {
    const answer = s.cells.map((c) => solution[c]).join('');
    const pair = clueOf(answer) as [string, string];
    const which = big ? (pick.int(10) < big.sly ? 1 : 0) : pick.int(2);
    return { num: nums[s.start] as number, dir: s.dir, start: s.start, len: s.len, answer, clue: pair[which] as string };
  });
  return { seed, variant, size: big?.size ?? 5, pattern, solution, entries, nums };
}
