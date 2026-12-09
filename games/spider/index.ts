import { rng } from '../core/prng';
import type { GameLogic, Score, ShareCtx } from '../core/types';
import { dealFor } from './deal';
import type { Deal, Suits } from './deal';
import { COLS, DEALS, RUN, UNDO_CAP, VALUES, cardCounts, initialState as freshState, isWon, linked, nextRow, rankOf, suitOf } from './rules';
import type { SpiderState } from './rules';
import { meta } from './meta';
import winnable from './winnable.json';

export interface SpiderPuzzle extends Deal {
  seed: number;
  variant: string;
  suits: Suits;
  /** The entry of the winnable list this puzzle was dealt from. */
  deal: number;
}

export type { SpiderState };

export const SUITS: Record<string, Suits> = { s1: 1, s2: 2, s4: 4 };
export const LISTS = winnable as Record<string, { seeds: number[]; tiers: string }>;

/** Every offered deal is one the solver can win: the seed picks an entry of that variant's list. */
export function dealSeedFor(seed: number, variant: string): number {
  const list = (LISTS[variant] ?? (LISTS.s2 as { seeds: number[] })).seeds;
  return list[rng(seed >>> 0).int(list.length)] as number;
}

function fmt(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x);

/**
 * Walk the undo stack newest to oldest on a private copy and say whether every entry can really be reversed on the board
 * it was recorded for. validate() checks each entry's shape; this checks it against the cards, so a hand-made or damaged
 * save cannot make Undo lose cards, leave a face-down card on top, or push a finished run onto the wrong column.
 * At most UNDO_CAP (200) cheap steps. Every state play() and undoLast() can produce passes.
 */
function undoable(p: SpiderPuzzle, st: SpiderState): boolean {
  const cols = st.cols.map((c) => c.slice());
  const down = st.down.slice();
  const found = st.found.slice();
  let stock = st.stock;
  /** The columns' invariant after a change: a column's face-down part stops short of its top card. */
  const sound = (c: number): boolean => down[c]! <= Math.max(0, cols[c]!.length - 1);
  /** Put the newest finished run back on `col` (the removal code `r` says which column and suit, and whether a card turned). */
  const reinstate = (r: number): boolean => {
    const col = r >> 3;
    const run = found.pop();
    if (!run || (r & 7) >> 1 !== suitOf(run[0] as number)) return false;
    const cards = cols[col]!;
    if (r & 1) {
      // a face-down card turned over when the run left: it was the only face-up card of the column, and it turns back
      if (cards.length === 0 || down[col] !== cards.length - 1) return false;
      down[col]!++;
    }
    for (const c of run) cards.push(c);
    return true;
  };
  for (let i = st.undo.length - 1; i >= 0; i--) {
    const e = st.undo[i] as number[];
    if (e[0] === 0) {
      const [, from, count, to, flipped, rem] = e as [number, number, number, number, number, number];
      if (rem >= 0 && (rem >> 3 !== to || !reinstate(rem))) return false;
      const dst = cols[to]!;
      const src = cols[from]!;
      if (count > dst.length || dst.length - count < down[to]!) return false;
      const moved = dst.slice(dst.length - count);
      for (let k = 0; k < moved.length - 1; k++) if (!linked(moved[k] as number, moved[k + 1] as number)) return false;
      const below = dst.length > count ? (dst[dst.length - count - 1] as number) : -1;
      if (below >= 0 && rankOf(below) !== rankOf(moved[0] as number) + 1) return false;
      if (flipped) {
        if (src.length === 0 || down[from] !== src.length - 1) return false;
        down[from]!++;
      }
      dst.length -= count;
      for (const c of moved) src.push(c);
      if (!sound(from) || !sound(to)) return false;
    } else {
      if (stock >= DEALS) return false;
      for (let k = e.length - 1; k >= 1; k--) if (!reinstate(e[k] as number)) return false;
      const row = nextRow(p.stock, stock + 1);
      for (let c = 0; c < COLS; c++) {
        const col = cols[c]!;
        if (col.length === 0 || col[col.length - 1] !== row[c]) return false;
        col.pop();
        if (!sound(c)) return false;
      }
      stock++;
    }
  }
  return true;
}

/**
 * A genVersion 1 save (cards are values, `found` lists the suits taken off) as a genVersion 2 state (cards are codes, `found`
 * lists the runs' cards). Deals are identical by value, so every card gets a code of its own value: the undealt stock keeps
 * the codes the puzzle's stock row has, the face-down cards keep the codes the deal gave them (they never moved), and every
 * other card, and each finished suit, takes any code of its value that is still unused. The undo stack is NOT carried over:
 * undoing a v1 deal would pop cards whose new codes are not the stock row's, which duplicates cards. Moves, hints and the
 * score carry over. Null when the save does not fit this deal, or when validate() would refuse the result.
 */
function migrateV1(p: SpiderPuzzle, state: unknown): SpiderState | null {
  const o = state as { cols?: unknown; down?: unknown; stock?: unknown; found?: unknown; moves?: unknown; hints?: unknown } | null;
  if (!o || typeof o !== 'object') return null;
  const { cols, down, stock, found, moves, hints } = o;
  if (!Array.isArray(cols) || cols.length !== COLS || !Array.isArray(down) || down.length !== COLS || !Array.isArray(found)) return null;
  if (!isInt(stock) || stock < 0 || stock > DEALS || !isInt(moves) || !isInt(hints) || found.length > 8) return null;
  const isValue = (x: unknown): x is number => isInt(x) && x >= 0 && x < VALUES;
  if (!cols.every((c) => Array.isArray(c) && c.every(isValue)) || !found.every((x) => isInt(x) && x >= 0 && x < 4)) return null;
  // the codes still free to hand out, by value: everything in play, minus what is already pinned
  const pool = new Map<number, number[]>();
  const put = (code: number): void => {
    const v = code % VALUES;
    if (!pool.has(v)) pool.set(v, []);
    (pool.get(v) as number[]).push(code);
  };
  p.cols.flat().forEach(put);
  p.stock.slice(0, (DEALS - stock) * COLS).forEach(put);
  const out: number[][] = cols.map(() => []);
  for (let c = 0; c < COLS; c++) {
    const col = cols[c] as number[];
    const d = down[c];
    if (!isInt(d) || d < 0 || d > col.length) return null;
    for (let i = 0; i < d; i++) {
      const code = p.cols[c]?.[i];
      const list = code === undefined ? undefined : pool.get(code % VALUES);
      if (code === undefined || code % VALUES !== col[i] || !list || !list.includes(code)) return null;
      list.splice(list.indexOf(code), 1);
      out[c]!.push(code);
    }
  }
  const take = (v: number): number | null => pool.get(v)?.pop() ?? null;
  for (let c = 0; c < COLS; c++) {
    const col = cols[c] as number[];
    for (let i = down[c] as number; i < col.length; i++) {
      const code = take(col[i] as number);
      if (code === null) return null;
      out[c]!.push(code);
    }
  }
  const runs: number[][] = [];
  for (const suit of found as number[]) {
    const run: number[] = [];
    for (let r = RUN - 1; r >= 0; r--) {
      const code = take(suit * 13 + r);
      if (code === null) return null;
      run.push(code);
    }
    runs.push(run);
  }
  const next: SpiderState = { cols: out, down: (down as number[]).slice(), stock, found: runs, moves, hints, undo: [] };
  return logic.validate?.(p, JSON.parse(JSON.stringify(next))) ? next : null;
}

const logic: GameLogic<SpiderPuzzle, SpiderState> = {
  ...meta,
  // 2: cards are identity codes (copy * 52 + value) and `found` lists each run's cards, so saves of 1 are void
  genVersion: 2,

  generate(seed, variant) {
    const v = variant in SUITS ? variant : 's2';
    const suits = SUITS[v] as Suits;
    const deal = dealSeedFor(seed, v);
    const d = dealFor(deal, suits);
    return { seed, variant: v, suits, deal, cols: d.cols, stock: d.stock };
  },

  initialState: (p) => freshState(p.cols),

  validate(p, s): s is SpiderState {
    const st = s as Partial<SpiderState> | null;
    if (!st || typeof st !== 'object') return false;
    const { cols, down, stock, found, moves, hints, undo } = st;
    if (!Array.isArray(cols) || cols.length !== COLS || !Array.isArray(down) || down.length !== COLS) return false;
    if (!isInt(stock) || stock < 0 || stock > DEALS) return false;
    if (!isInt(moves) || moves < 0 || !isInt(hints) || hints < 0) return false;
    if (!Array.isArray(undo) || undo.length > UNDO_CAP) return false;
    // every card is one of this puzzle's 104 codes; whether each occurs exactly once is checked below
    const known = new Set<number>([...p.cols.flat(), ...p.stock]);
    const isCard = (x: unknown): x is number => isInt(x) && known.has(x);
    for (let c = 0; c < COLS; c++) {
      const col = cols[c];
      if (!Array.isArray(col) || !col.every(isCard)) return false;
      const d = down[c];
      if (!isInt(d) || d < 0 || d > Math.max(0, col.length - 1)) return false;
    }
    // a taken-off run is a genuine K-to-A run of one suit
    if (!Array.isArray(found) || found.length > 8) return false;
    for (const run of found) {
      if (!Array.isArray(run) || run.length !== RUN || !run.every(isCard)) return false;
      const suit = suitOf(run[0] as number);
      if (!run.every((x, k) => suitOf(x) === suit && rankOf(x) === RUN - 1 - k)) return false;
    }
    let deals = 0;
    let removed = 0;
    for (const e of undo) {
      if (!Array.isArray(e) || e.length < 1 || e.length > 12 || !e.every(isInt)) return false;
      const rem = (x: number): boolean => x === -1 || (x >= 0 && x < COLS * 8 && ((x % 8) >> 1) < p.suits);
      if (e[0] === 0) {
        const [, from, count, to, flipped, r] = e as number[] as [number, number, number, number, number, number];
        if (e.length !== 6 || from < 0 || from >= COLS || to < 0 || to >= COLS || from === to) return false;
        if (count < 1 || count > RUN || (flipped !== 0 && flipped !== 1) || !rem(r)) return false;
        if (r >= 0) removed++;
      } else if (e[0] === 1) {
        deals++;
        for (let i = 1; i < e.length; i++) if (!rem(e[i] as number) || (e[i] as number) < 0) return false;
        removed += e.length - 1;
      } else return false;
    }
    if (deals > DEALS - stock || removed > found.length) return false;
    // exactly the 104 cards of this puzzle, each once, wherever it now is
    const have = cardCounts(st as SpiderState, p.stock);
    if (have.size !== known.size || ![...have.values()].every((n) => n === 1)) return false;
    return undoable(p, st as SpiderState);
  },

  migrate: (p, state, from) => (from === 1 ? migrateV1(p, state) : null),

  isComplete: (_p, s) => isWon(s),

  score: (_p, s): Score => ({ solved: isWon(s), moves: s.moves, hints: s.hints }),

  share(p, s, ctx: ShareCtx) {
    return `${fmt(ctx.timeMs)}, ${s.moves} moves`;
  },

  summary: (_p, s) => `${s.found.length}/8`,
};

export default logic;
