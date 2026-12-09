import { SCAN_BUDGET } from './deals';
import { K, COLS, mv, mvA, mvB, mvKind, mvN, options, play, sourceCard, suitOf } from './rules';
import type { Dest, KState, Source } from './rules';
import { solve } from './solver';

/** What a hint points at: the card to move (-1 for the stock) and where it should go. */
export interface HintTarget {
  /** The packed move. */
  move: number;
  /** Bottom card of the moving run, or -1 when the hint is to use the stock. */
  card: number;
  stock: boolean;
  dest: Dest | null;
}

/** Describe a packed move against the state it is played from. */
export function describe(s: KState, m: number): HintTarget {
  switch (mvKind(m)) {
    case K.DRAW:
    case K.RECYCLE:
      return { move: m, card: -1, stock: true, dest: null };
    case K.W2T:
      return { move: m, card: sourceCard(s, { k: 'w' }), stock: false, dest: { k: 't', col: mvB(m) } };
    case K.W2F:
      return { move: m, card: sourceCard(s, { k: 'w' }), stock: false, dest: { k: 'f' } };
    case K.T2F: {
      const col = s.tab[mvA(m)]!;
      return { move: m, card: col[col.length - 1]!, stock: false, dest: { k: 'f' } };
    }
    case K.T2T: {
      const col = s.tab[mvA(m)]!;
      return { move: m, card: col[col.length - mvN(m)]!, stock: false, dest: { k: 't', col: mvB(m) } };
    }
    default:
      return { move: m, card: sourceCard(s, { k: 'f', suit: mvA(m) }), stock: false, dest: { k: 't', col: mvB(m) } };
  }
}

/** Is `m` the move that takes back the newest entry of the undo list? A hint must never walk the player round in a circle. */
function undoesLast(s: KState, m: number): boolean {
  const last = s.undo[s.undo.length - 1];
  if (last === undefined || mvKind(last) !== K.T2T || mvKind(m) !== K.T2T) return false;
  return mvA(m) === mvB(last) && mvB(m) === mvA(last) && mvN(m) === mvN(last);
}

/**
 * Rules of thumb for when the solver finds nothing (the player has painted themselves into a corner).
 * Only moves that make progress count: a card to a foundation, a move that turns a card up or empties a
 * column, or a waste card to the table. Sliding part of a run sideways is never a hint. When nothing on the
 * table helps, drawing is suggested only if a full pass through the stock brings up a playable card.
 */
function rough(s: KState, draw: number): number | null {
  let best: { score: number; move: number } | null = null;
  const consider = (src: Source, minScore: number) => {
    for (const o of options(s, src)) {
      if (o.score < minScore || undoesLast(s, o.move)) continue;
      if (!best || o.score > best.score) best = { score: o.score, move: o.move };
      break;
    }
  };
  consider({ k: 'w' }, 0);
  for (let c = 0; c < COLS; c++) {
    const col = s.tab[c]!;
    if (col.length === 0) continue;
    // the whole face-up run: turning a card up or emptying the column; the top card: only to a foundation
    consider({ k: 't', col: c, idx: s.down[c]! }, 40);
    if (col.length - 1 > s.down[c]!) consider({ k: 't', col: c, idx: col.length - 1 }, 100);
  }
  const b = best as { score: number; move: number } | null;
  if (b) return b.move;
  const first = s.stock.length > 0 ? mv(K.DRAW) : s.waste.length > 0 ? mv(K.RECYCLE) : -1;
  if (first < 0) return null;
  let cur: KState | null = s;
  for (let i = 0; cur && i < s.stock.length + s.waste.length + 2; i++) {
    cur = play(cur, cur.stock.length > 0 ? mv(K.DRAW) : mv(K.RECYCLE), draw);
    if (cur && options(cur, { k: 'w' }).length > 0) return first;
  }
  return null;
}

/** A useful legal move: the first step of a winning line when the solver can still find one, else a sensible one. */
export function findHint(s: KState, draw: number, budget = SCAN_BUDGET): HintTarget | null {
  const r = solve(s, draw, budget);
  const m = r.won && r.plan.length > 0 ? r.plan[0]! : rough(s, draw);
  if (m === null) return null;
  return describe(s, m);
}

/** The table without move counters or undo list: two positions with the same signature are the same position. */
export const signature = (s: KState): string => `${s.tab.map((c) => c.join(',')).join('|')}/${s.down.join('')}/${s.found.join(',')}/${s.stock.join(',')}/${s.waste.join(',')}`;

const LOST_CAP = 200;

/**
 * Hints that stay consistent: the solver's winning line is kept and followed for as long as the player stays
 * on it (or returns to it), and the solver runs again only when they leave it.
 */
export class HintPlanner {
  private plan: number[] = [];
  private at = new Map<string, number>();
  /** Positions the solver searched without finding a win, with the budget it spent: asking again would burn it all again. */
  private lost = new Map<string, number>();

  hint(s: KState, draw: number, budget = SCAN_BUDGET): HintTarget | null {
    const sig = signature(s);
    let i = this.at.get(sig);
    if (i === undefined || i >= this.plan.length) {
      if ((this.lost.get(sig) ?? -1) >= budget) {
        const m = rough(s, draw);
        return m === null ? null : describe(s, m);
      }
      const r = solve(s, draw, budget);
      if (!r.won) {
        if (this.lost.size >= LOST_CAP) this.lost.clear();
        this.lost.set(sig, budget);
      }
      this.plan = r.won ? r.plan : [];
      this.at = new Map();
      let cur: KState | null = s;
      for (let k = 0; cur && k <= this.plan.length; k++) {
        this.at.set(signature(cur), k);
        cur = k < this.plan.length ? play(cur, this.plan[k]!, draw) : null;
      }
      i = 0;
      if (this.plan.length === 0) {
        const m = rough(s, draw);
        return m === null ? null : describe(s, m);
      }
    }
    return describe(s, this.plan[i]!);
  }
}

export const foundationSuit = (card: number): number => suitOf(card);
