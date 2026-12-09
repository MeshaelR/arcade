/**
 * Everything here searches on card VALUES (code % 52), never on identities: with identities the eight copies
 * of a 1-suit card would hash as different cards and the transposition tables and the Hinter's remembered
 * line would miss positions they should recognise. The public entry points (solveFrom, Hinter) normalise
 * once; actions are positional, so they apply to an id board unchanged.
 *
 * A perfect-information Spider player. It sees the face-down cards and the stock, so "winnable" means
 * "there is a winning line for someone who knew the order of every card" (the deals offered to players
 * come from the list of deals this solver won). Between two deals it explores the tableau best-first
 * with a hand-made evaluation; after each deal it keeps the K best boards. Deterministic: no clock,
 * no Math.random, so the same deal and tier always give the same answer.
 */
import { COLS, VALUES, canDeal, canDealStrict, canMove, cloneBoard, dealInPlace, forkBoard, linked, moveInPlace, nextRow, rankOf, suitOf, targets, valueBoard } from './rules';
import type { Action, Board } from './rules';

/** Packed action: -1 = deal, else (from * 128 + idx) * 10 + to. */
export type Code = number;
export const DEAL_CODE: Code = -1;
export const packMove = (from: number, idx: number, to: number): Code => (from * 128 + idx) * 10 + to;
export function unpack(code: Code): Action {
  if (code < 0) return { kind: 'deal' };
  const to = code % 10;
  const rest = (code - to) / 10;
  return { kind: 'move', from: Math.floor(rest / 128), idx: rest % 128, to };
}

/** Candidate actions in a position, pruned so the branching factor stays small. */
export function genCodes(b: Board, out: Code[] = []): Code[] {
  out.length = 0;
  for (let s = 0; s < COLS; s++) {
    const src = b.cols[s] as number[];
    const n = src.length;
    if (n === 0) continue;
    const d = b.down[s] as number;
    let start = n - 1;
    while (start > d && linked(src[start - 1] as number, src[start] as number)) start--;
    // a different-suit "one higher" card under the run makes a move onto another different suit a lateral one
    const under = start > d ? (src[start - 1] as number) : -1;
    for (let j = start; j < n; j++) {
      const x = src[j] as number;
      const lateralFrom = j === start && under >= 0 && rankOf(under) === rankOf(x) + 1;
      for (const t of targets(b, s, j)) {
        const dst = b.cols[t] as number[];
        if (dst.length === 0) {
          if (j === start || j === n - 1) out.push(packMove(s, j, t));
          continue;
        }
        const same = suitOf(dst[dst.length - 1] as number) === suitOf(x);
        if (j > start && !same) continue; // split a run only to build on its own suit
        if (lateralFrom && !same) continue;
        out.push(packMove(s, j, t));
      }
    }
  }
  if (canDealStrict(b)) out.push(DEAL_CODE);
  return out;
}

const W = { found: 4000, down: 45, empty: 130, same: 26, diff: 7, brk: 10, king: 12, buried: 3, stock: 150 };

/** Higher is better. */
export function evaluate(b: Board): number {
  let s = b.found.length * W.found + b.stock * W.stock;
  for (let c = 0; c < COLS; c++) {
    const col = b.cols[c] as number[];
    const n = col.length;
    if (n === 0) {
      s += W.empty;
      continue;
    }
    const d = b.down[c] as number;
    s -= d * W.down;
    if (d === 0 && rankOf(col[0] as number) === 12) s += W.king;
    for (let i = d; i < n - 1; i++) {
      const x = col[i] as number;
      const y = col[i + 1] as number;
      if (linked(x, y)) s += W.same;
      else if (rankOf(x) === rankOf(y) + 1) s += W.diff;
      else {
        s -= W.brk;
        // a small card under a bigger one, with more on top, is work waiting to be undone
        if (rankOf(y) > rankOf(x)) s -= W.buried * (n - 1 - i);
      }
    }
  }
  return s;
}

const mix = (h: number): number => {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

/** 52-bit hash of a position; column order does not matter (columns are interchangeable). */
export function hashBoard(b: Board): number {
  let a = b.stock * 7919 + 1;
  let x = b.stock * 104729 + 7;
  for (let c = 0; c < COLS; c++) {
    const col = b.cols[c] as number[];
    let h = Math.imul((b.down[c] as number) + 1, 0x9e3779b1) ^ col.length;
    for (let i = 0; i < col.length; i++) h = Math.imul(h ^ ((col[i] as number) + 1), 0x01000193) + i;
    const m = mix(h);
    a = (a + m) >>> 0;
    x = (x ^ mix(m + 0x7f4a7c15)) >>> 0;
  }
  return (a >>> 0) * 1048576 + (x & 0xfffff);
}

class Heap {
  private s: number[] = [];
  private i: number[] = [];
  get size(): number {
    return this.s.length;
  }
  push(score: number, id: number): void {
    const s = this.s;
    const ix = this.i;
    let k = s.length;
    s.push(score);
    ix.push(id);
    while (k > 0) {
      const p = (k - 1) >> 1;
      if ((s[p] as number) >= score) break;
      s[k] = s[p] as number;
      ix[k] = ix[p] as number;
      k = p;
    }
    s[k] = score;
    ix[k] = id;
  }
  pop(): number {
    const s = this.s;
    const ix = this.i;
    const top = ix[0] as number;
    const ls = s.pop() as number;
    const li = ix.pop() as number;
    const n = s.length;
    if (n > 0) {
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= n) break;
        if (c + 1 < n && (s[c + 1] as number) > (s[c] as number)) c++;
        if ((s[c] as number) <= ls) break;
        s[k] = s[c] as number;
        ix[k] = ix[c] as number;
        k = c;
      }
      s[k] = ls;
      ix[k] = li;
    }
    return top;
  }
}

export interface Tier {
  /** Boards kept after each deal. */
  keep: number;
  /** Positions expanded per kept board between deals. */
  nodes: number;
}
/** Escalating effort; a deal's tier is the first one that wins it. */
export const TIERS: readonly Tier[] = [
  { keep: 3, nodes: 400 },
  { keep: 6, nodes: 1500 },
  { keep: 12, nodes: 4000 },
  { keep: 24, nodes: 12000 },
];

export interface SolveResult {
  actions: Action[];
}

interface SNode {
  board: Board | null;
  parent: number;
  code: Code;
}

/** Search for a winning line from `start` (a board whose top cards are all face up). */
export function solveFrom(start: Board, stockCards: readonly number[], tier: Tier): SolveResult | null {
  const nodes: SNode[] = [{ board: valueBoard(start), parent: -1, code: 0 }];
  stockCards = stockCards.map((c) => c % VALUES);
  const add = (board: Board, parent: number, code: Code): number => nodes.push({ board, parent, code }) - 1;
  const path = (id: number, last: Code): Action[] => {
    const out: Action[] = [unpack(last)];
    while (id > 0) {
      out.push(unpack((nodes[id] as SNode).code));
      id = (nodes[id] as SNode).parent;
    }
    return out.reverse();
  };
  let roots = [0];
  const buf: Code[] = [];
  const stages = start.stock;
  for (let stage = 0; stage <= stages; stage++) {
    const seen = new Set<number>();
    const pool: { score: number; id: number }[] = [];
    const last = stage === stages;
    const firstId = nodes.length;
    for (const root of roots) {
      const rb = (nodes[root] as SNode).board as Board;
      const h0 = hashBoard(rb);
      if (seen.has(h0)) continue;
      seen.add(h0);
      const heap = new Heap();
      heap.push(evaluate(rb), root);
      const visited: { score: number; id: number }[] = [];
      let budget = last ? tier.nodes * 3 : tier.nodes;
      while (heap.size > 0 && budget-- > 0) {
        const id = heap.pop();
        const board = (nodes[id] as SNode).board as Board;
        if (!last && canDealStrict(board)) visited.push({ score: evaluate(board), id });
        genCodes(board, buf);
        for (const code of buf) {
          if (code < 0) continue; // a deal ends the stage; handled below
          const a = unpack(code) as { kind: 'move'; from: number; idx: number; to: number };
          const child = forkBoard(board, a.from, a.to);
          moveInPlace(child, a.from, a.idx, a.to);
          if (child.found.length === 8) return { actions: path(id, code) };
          const h = hashBoard(child);
          if (seen.has(h)) continue;
          seen.add(h);
          heap.push(evaluate(child), add(child, id, code));
        }
      }
      if (last) continue;
      visited.sort((p, q) => q.score - p.score);
      for (let i = 0; i < Math.min(visited.length, 16); i++) {
        const v = visited[i] as { score: number; id: number };
        const board = cloneBoard((nodes[v.id] as SNode).board as Board);
        dealInPlace(board, nextRow(stockCards, board.stock));
        pool.push({ score: evaluate(board), id: add(board, v.id, DEAL_CODE) });
      }
    }
    if (last) return null;
    pool.sort((p, q) => q.score - p.score);
    const keep: number[] = [];
    const keepSeen = new Set<number>();
    for (const p of pool) {
      const h = hashBoard((nodes[p.id] as SNode).board as Board);
      if (keepSeen.has(h)) continue;
      keepSeen.add(h);
      keep.push(p.id);
      if (keep.length >= tier.keep) break;
    }
    if (keep.length === 0) return null;
    // only the kept boards are needed again; the rest of this stage keeps just its parent link and action
    const keepSet = new Set(keep);
    for (let i = Math.min(firstId, ...roots); i < nodes.length; i++) if (!keepSet.has(i)) (nodes[i] as SNode).board = null;
    roots = keep;
  }
  return null;
}

/** Win from the very first layout of a deal. Returns the tier index that won it, or -1. */
export function solveDeal(cols: readonly (readonly number[])[], stockCards: readonly number[], maxTier = TIERS.length - 1): { tier: number; actions: Action[] } | null {
  const start: Board = { cols: cols.map((c) => c.slice()), down: cols.map((c) => Math.max(0, c.length - 1)), stock: 5, found: [] };
  for (let t = 0; t <= maxTier; t++) {
    const r = solveFrom(start, stockCards, TIERS[t] as Tier);
    if (r) return { tier: t, actions: r.actions };
  }
  return null;
}

/** The board after one action, or null when it is not legal. Never mutates `b`. */
export function applyAction(b: Board, a: Action, stockCards: readonly number[]): Board | null {
  if (a.kind === 'deal') {
    if (!canDealStrict(b)) return null;
    const child = cloneBoard(b);
    dealInPlace(child, nextRow(stockCards, b.stock));
    return child;
  }
  if (!canMove(b, a.from, a.idx, a.to)) return null;
  const child = forkBoard(b, a.from, a.to);
  moveInPlace(child, a.from, a.idx, a.to);
  return child;
}

/** Exact identity of a board (column order matters here: the player sees the columns). */
export function boardKey(b: Board): string {
  return `${b.cols.map((c) => c.map((x) => x % VALUES).join(',')).join('|')}/${b.down.join(',')}/${b.stock}/${b.found.length}`;
}

/** Search effort a hint may spend on a winning line before settling for a single good-looking step. */
export const HINT_TIERS = 3;

/**
 * Serves the Hint button. A winning line, once found, is remembered with the board expected before each of
 * its steps, so pressing Hint again walks the same line instead of searching afresh (fresh searches
 * disagree with each other and used to send the player round in circles). When no line is found, the best
 * looking step is offered, but never one that leads to a board this hinter has already shown or offered.
 */
export class Hinter {
  private line: { keys: string[]; actions: Action[] } | null = null;
  private readonly seen = new Set<string>();

  private readonly stockCards: readonly number[];

  constructor(stockCards: readonly number[]) {
    this.stockCards = stockCards.map((c) => c % VALUES);
  }

  /** Forget everything (a new deal of the cards, or the player wants a fresh start). */
  reset(): void {
    this.line = null;
    this.seen.clear();
  }

  next(board: Board): Action | null {
    const b = valueBoard(board);
    // the endgame deal (fewer than ten cards on the table, a column empty) is the one way forward, and the search never
    // looks at it: without this the hint would shuffle cards between empty columns for ever
    if (canDeal(b) && !canDealStrict(b)) return { kind: 'deal' };
    const key = boardKey(b);
    this.seen.add(key);
    const onLine = this.line ? this.line.keys.indexOf(key) : -1;
    if (this.line && onLine >= 0 && this.line.actions[onLine]) return this.line.actions[onLine] as Action;
    this.line = null;
    for (let t = 0; t < Math.min(HINT_TIERS, TIERS.length); t++) {
      const r = solveFrom(b, this.stockCards, TIERS[t] as Tier);
      if (!r || r.actions.length === 0) continue;
      const keys: string[] = [];
      let cur: Board = b;
      let ok = true;
      for (const a of r.actions) {
        keys.push(boardKey(cur));
        const n = applyAction(cur, a, this.stockCards);
        if (!n) {
          ok = false;
          break;
        }
        cur = n;
      }
      if (!ok) continue;
      this.line = { keys, actions: r.actions };
      return r.actions[0] as Action;
    }
    let best: Action | null = null;
    let bestScore = -Infinity;
    for (const code of genCodes(b)) {
      const a = unpack(code);
      const child = applyAction(b, a, this.stockCards);
      if (!child) continue;
      const ck = boardKey(child);
      if (this.seen.has(ck)) continue;
      const sc = evaluate(child) - (code < 0 ? 250 : 0);
      if (sc > bestScore) {
        bestScore = sc;
        best = a;
      }
    }
    if (best) {
      const child = applyAction(b, best, this.stockCards);
      if (child) this.seen.add(boardKey(child));
    }
    return best;
  }
}
