import { K, COLS, mv, mvA, mvB, mvKind, mvN, options, sourceCard, suitOf } from './rules';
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

/** Rules of thumb for when the solver finds nothing (the player has painted themselves into a corner). */
function rough(s: KState): number | null {
  let best: { score: number; move: number } | null = null;
  const consider = (src: Source) => {
    const o = options(s, src)[0];
    if (o && (!best || o.score > best.score)) best = { score: o.score, move: o.move };
  };
  consider({ k: 'w' });
  for (let c = 0; c < COLS; c++) {
    const col = s.tab[c]!;
    for (let i = s.down[c]!; i < col.length; i++) consider({ k: 't', col: c, idx: i });
  }
  const b = best as { score: number; move: number } | null;
  if (b && b.score >= 20) return b.move;
  if (s.stock.length > 0) return mv(K.DRAW);
  if (s.waste.length > 0) return mv(K.RECYCLE);
  return b ? b.move : null;
}

/** A useful legal move: the first step of a winning line when the solver can still find one, else a sensible one. */
export function findHint(s: KState, draw: number, budget = 4000): HintTarget | null {
  const r = solve(s, draw, budget);
  const m = r.won && r.plan.length > 0 ? r.plan[0]! : rough(s);
  if (m === null) return null;
  return describe(s, m);
}

export const foundationSuit = (card: number): number => suitOf(card);
