/**
 * Klondike solver: depth-first search with a transposition table and a deterministic node budget.
 * It sees every card (face-down ones too), so a win it finds is a proof that the deal is winnable.
 *
 * The search works on macro actions (a waste card played after however many draws it takes; a tableau run;
 * a card to a foundation), then `solve` replays the winning line through the real rules (`play`), so what it
 * returns is a list of primitive moves the game accepts, one by one.
 *
 * Foundation moves that can never hurt (aces, twos, and cards whose opposite-coloured predecessors are
 * already up) are made automatically. Moves back from a foundation are not searched.
 */
import { COLS, K, SUITS, cardOf, isRed, mv, play, rankOf, suitOf, drawOrder, foundTotal } from './rules';
import type { KState } from './rules';

interface SS {
  tab: number[][];
  down: number[];
  found: number[];
  /** Cards on stock and waste in cyclic draw order; the first `p` form the waste (its top is D[p-1]). */
  D: number[];
  p: number;
}

/** Macro actions, packed as [type, x, y, z]. */
const A_T2F = 0; // x = column
const A_T2T = 1; // x = from, y = to, z = n
const A_W = 2; // x = card, y = destination (0..6 column, 7 foundation)

type Action = [number, number, number, number];

export interface SolveResult {
  won: boolean;
  /** Search nodes spent. */
  nodes: number;
  /** True when the whole space was searched without a win (and without hitting the budget): provably unwinnable here. */
  exhausted: boolean;
  /** Primitive moves (inputs for `play`) from the given state to a win. Empty unless won. */
  plan: number[];
}

const CH: string[] = Array.from({ length: 64 }, (_, i) => String.fromCharCode(48 + i));

function safeToFoundation(ss: SS, card: number): boolean {
  const r = rankOf(card);
  if (r <= 2) return true;
  // both opposite-coloured cards of rank r-1 must already be up: nothing will need this card as a base
  const red = isRed(card);
  for (let s = 0; s < SUITS; s++) if (isRed(cardOf(s, 1)) !== red && ss.found[s]! < r - 1) return false;
  return true;
}

class Search {
  readonly seen = new Set<string>();
  nodes = 0;
  aborted = false;
  readonly path: Action[] = [];
  constructor(
    readonly draw: number,
    readonly budget: number,
  ) {}

  key(s: SS): string {
    let k = CH[s.found[0]!]! + CH[s.found[1]!]! + CH[s.found[2]!]! + CH[s.found[3]!]!;
    for (let c = 0; c < COLS; c++) {
      const col = s.tab[c]!;
      k += '|' + CH[s.down[c]!];
      for (let i = 0; i < col.length; i++) k += CH[col[i]!];
    }
    k += '#';
    const D = s.D;
    if (this.draw === 1) {
      // every rotation of the cycle is reachable by drawing, so they are one state
      let lo = 0;
      for (let i = 1; i < D.length; i++) if (D[i]! < D[lo]!) lo = i;
      for (let i = 0; i < D.length; i++) k += CH[D[(lo + i) % D.length]!];
    } else {
      for (let i = 0; i < D.length; i++) k += CH[D[i]!];
      k += '@' + CH[s.p];
    }
    return k;
  }

  /** Make every safe foundation move in place. Returns how many actions were pushed on the path. */
  safeMoves(s: SS): number {
    let pushed = 0;
    for (let again = true; again; ) {
      again = false;
      for (let c = 0; c < COLS; c++) {
        const col = s.tab[c]!;
        if (col.length === 0) continue;
        const card = col[col.length - 1]!;
        if (s.found[suitOf(card)] === rankOf(card) - 1 && safeToFoundation(s, card)) {
          col.pop();
          if (col.length > 0 && s.down[c] === col.length) s.down[c]!--;
          s.found[suitOf(card)]!++;
          this.path.push([A_T2F, c, 0, 0]);
          pushed++;
          again = true;
        }
      }
      if (s.p > 0) {
        const card = s.D[s.p - 1]!;
        if (s.found[suitOf(card)] === rankOf(card) - 1 && safeToFoundation(s, card)) {
          s.D = s.D.slice();
          s.D.splice(s.p - 1, 1);
          s.p--;
          s.found[suitOf(card)]!++;
          this.path.push([A_W, card, 7, 0]);
          pushed++;
          again = true;
        }
      }
    }
    return pushed;
  }

  dfs(s: SS): boolean {
    const mark = this.path.length;
    this.safeMoves(s);
    if (s.found[0]! + s.found[1]! + s.found[2]! + s.found[3]! === 52) return true;
    const k = this.key(s);
    if (this.seen.has(k)) {
      this.path.length = mark;
      return false;
    }
    this.seen.add(k);
    if (++this.nodes > this.budget) {
      this.aborted = true;
      this.path.length = mark;
      return false;
    }

    // candidate macro moves with a priority each
    const cands: { pri: number; a: Action; to: SS | null }[] = [];
    let emptyCol = -1;
    for (let c = 0; c < COLS; c++) if (s.tab[c]!.length === 0) {
      emptyCol = c;
      break;
    }

    for (let c = 0; c < COLS; c++) {
      const col = s.tab[c]!;
      const len = col.length;
      if (len === 0) continue;
      const top = col[len - 1]!;
      if (s.found[suitOf(top)] === rankOf(top) - 1) {
        cands.push({ pri: 80, a: [A_T2F, c, 0, 0], to: null });
      }
      for (let idx = s.down[c]!; idx < len; idx++) {
        const card = col[idx]!;
        const n = len - idx;
        const partial = idx > s.down[c]!;
        const reveals = !partial && idx > 0;
        const empties = !partial && idx === 0;
        for (let j = 0; j < COLS; j++) {
          if (j === c) continue;
          const tj = s.tab[j]!;
          if (tj.length === 0) {
            if (rankOf(card) !== 13 || j !== emptyCol || idx === 0) continue;
          } else {
            const t = tj[tj.length - 1]!;
            if (rankOf(t) !== rankOf(card) + 1 || isRed(t) === isRed(card)) continue;
          }
          let pri = partial ? 5 : empties ? 65 : 100 + s.down[c]!;
          if (!partial && !reveals && !empties) pri = 10;
          if (tj.length === 0) pri -= 3;
          cands.push({ pri, a: [A_T2T, c, j, n], to: null });
        }
      }
    }

    // waste cards, reachable by drawing (and recycling)
    const D = s.D;
    const len = D.length;
    if (len > 0) {
      const visited = new Uint8Array(len + 1);
      let q = s.p;
      for (let step = 0; step <= len + 1; step++) {
        if (visited[q]) break;
        visited[q] = 1;
        if (q > 0) {
          const card = D[q - 1]!;
          if (s.found[suitOf(card)] === rankOf(card) - 1) cands.push({ pri: 85, a: [A_W, card, 7, q], to: null });
          let sawEmpty = false;
          for (let j = 0; j < COLS; j++) {
            const tj = s.tab[j]!;
            if (tj.length === 0) {
              if (rankOf(card) !== 13 || sawEmpty) continue;
              sawEmpty = true;
              cands.push({ pri: 60, a: [A_W, card, j, q], to: null });
            } else {
              const t = tj[tj.length - 1]!;
              if (rankOf(t) === rankOf(card) + 1 && isRed(t) !== isRed(card)) cands.push({ pri: 70, a: [A_W, card, j, q], to: null });
            }
          }
        }
        q = q === len ? Math.min(this.draw, len) : Math.min(q + this.draw, len);
      }
    }

    cands.sort((x, y) => y.pri - x.pri);
    for (const c of cands) {
      const child = this.apply(s, c.a);
      this.path.push([c.a[0], c.a[1], c.a[2], c.a[3] === undefined ? 0 : c.a[0] === A_W ? 0 : c.a[3]]);
      if (this.dfs(child)) return true;
      this.path.pop();
      if (this.aborted) break;
    }
    this.path.length = mark;
    return false;
  }

  apply(s: SS, a: Action): SS {
    const t: SS = { tab: s.tab.map((c) => c.slice()), down: s.down.slice(), found: s.found.slice(), D: s.D, p: s.p };
    if (a[0] === A_T2F) {
      const col = t.tab[a[1]]!;
      const card = col.pop()!;
      if (col.length > 0 && t.down[a[1]] === col.length) t.down[a[1]]!--;
      t.found[suitOf(card)]!++;
    } else if (a[0] === A_T2T) {
      const from = t.tab[a[1]]!;
      const moved = from.splice(from.length - a[3], a[3]);
      for (const c of moved) t.tab[a[2]]!.push(c);
      if (from.length > 0 && t.down[a[1]] === from.length) t.down[a[1]]!--;
    } else {
      const card = a[1];
      const q = a[3];
      t.D = s.D.slice();
      t.D.splice(q - 1, 1);
      t.p = q - 1;
      if (a[2] === 7) t.found[suitOf(card)]!++;
      else t.tab[a[2]]!.push(card);
    }
    return t;
  }
}

/** Turn the macro path into primitive moves by replaying it through the real rules. Null if the rules disagree. */
function expand(start: KState, draw: number, path: Action[]): number[] | null {
  const out: number[] = [];
  let s = start;
  const step = (m: number): boolean => {
    const n = play(s, m, draw);
    if (!n) return false;
    s = n;
    out.push(m);
    return true;
  };
  for (const a of path) {
    if (a[0] === A_T2F) {
      if (!step(mv(K.T2F, a[1]))) return null;
    } else if (a[0] === A_T2T) {
      if (!step(mv(K.T2T, a[1], a[2], a[3]))) return null;
    } else {
      for (let guard = 0; s.waste[s.waste.length - 1] !== a[1]; guard++) {
        if (guard > 80) return null;
        if (!step(s.stock.length > 0 ? mv(K.DRAW) : mv(K.RECYCLE))) return null;
      }
      if (!step(a[2] === 7 ? mv(K.W2F) : mv(K.W2T, 0, a[2]))) return null;
    }
  }
  return foundTotal(s) === 52 ? out : null;
}

/** Search for a win from `state`. Deterministic for a given state, draw and budget. */
export function solve(state: KState, draw: number, budget: number): SolveResult {
  const D = drawOrder(state);
  const root: SS = { tab: state.tab.map((c) => c.slice()), down: state.down.slice(), found: state.found.slice(), D, p: state.waste.length };
  const search = new Search(draw, budget);
  const won = search.dfs(root);
  if (!won) return { won: false, nodes: search.nodes, exhausted: !search.aborted, plan: [] };
  const plan = expand(state, draw, search.path);
  if (!plan) throw new Error('solver line rejected by the rules engine');
  return { won: true, nodes: search.nodes, exhausted: false, plan };
}
