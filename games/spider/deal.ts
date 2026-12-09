import { rng } from '../core/prng';
import { COLS, DEALS } from './rules';

export type Suits = 1 | 2 | 4;

/**
 * The 104 cards of a variant in a fixed order (before shuffling), as card codes (copy * 52 + suit * 13 +
 * rank). The order is the old value-only deck's, so every seed deals the same deal by value; the copy index
 * only gives each card its own identity.
 */
export function deck(suits: Suits): number[] {
  const out: number[] = [];
  const copies = 8 / suits;
  for (let s = 0; s < suits; s++) for (let k = 0; k < copies; k++) for (let r = 0; r < 13; r++) out.push(k * 52 + s * 13 + r);
  return out;
}

export interface Deal {
  /** Initial tableau, bottom to top: columns 0-3 hold 6 cards, columns 4-9 hold 5. */
  cols: number[][];
  /** The 50 cards left in the stock, dealt ten at a time in this order. */
  stock: number[];
}

/** Shuffle with the shared PRNG and lay out the tableau. `dealSeed` is an entry of the winnable list. */
export function dealFor(dealSeed: number, suits: Suits): Deal {
  const cards = rng(dealSeed).shuffle(deck(suits));
  const cols: number[][] = [];
  let at = 0;
  for (let c = 0; c < COLS; c++) {
    const n = c < 4 ? 6 : 5;
    cols.push(cards.slice(at, at + n));
    at += n;
  }
  return { cols, stock: cards.slice(at, at + DEALS * COLS) };
}
