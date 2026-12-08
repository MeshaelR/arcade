import { rng } from '../core/prng';
import type { GameLogic, Score, ShareCtx } from '../core/types';
import { dealFor } from './deal';
import type { Deal, Suits } from './deal';
import { COLS, DEALS, UNDO_CAP, cardCounts, initialState as freshState, isWon } from './rules';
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

const logic: GameLogic<SpiderPuzzle, SpiderState> = {
  ...meta,
  genVersion: 1,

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
    if (!Array.isArray(found) || found.length > 8 || !found.every((x) => isInt(x) && x >= 0 && x < p.suits)) return false;
    if (!isInt(moves) || moves < 0 || !isInt(hints) || hints < 0) return false;
    if (!Array.isArray(undo) || undo.length > UNDO_CAP) return false;
    for (let c = 0; c < COLS; c++) {
      const col = cols[c];
      if (!Array.isArray(col) || !col.every((x) => isInt(x) && x >= 0 && x < p.suits * 13)) return false;
      const d = down[c];
      if (!isInt(d) || d < 0 || d > Math.max(0, col.length - 1)) return false;
    }
    for (const e of undo) {
      if (!Array.isArray(e) || e.length < 1 || e.length > 12 || !e.every(isInt)) return false;
      if (e[0] === 0 ? e.length !== 6 : e[0] !== 1) return false;
    }
    // the same 104 cards the deal started with, wherever they now are
    const have = cardCounts(st as SpiderState, p.stock);
    const want = cardCounts({ cols: p.cols, down: [], stock: DEALS, found: [] }, p.stock);
    return have.every((n, i) => n === want[i]);
  },

  isComplete: (_p, s) => isWon(s),

  score: (_p, s): Score => ({ solved: isWon(s), moves: s.moves, hints: s.hints }),

  share(p, s, ctx: ShareCtx) {
    const label = meta.variants.find((v) => v.id === p.variant)?.label ?? p.variant;
    const which = ctx.mode === 'daily' && ctx.day ? ctx.day : `#${ctx.seed}`;
    return `Spider ${label} ${which} — ${fmt(ctx.timeMs)}, ${s.moves} moves`;
  },

  summary: (_p, s) => `${s.found.length}/8`,
};

export default logic;
