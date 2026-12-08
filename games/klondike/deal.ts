import { rng } from '../core/prng';
import type { KPuzzle } from './rules';

/** The 52 cards in the order a deal seed shuffles them to: 28 for the tableau (columns 1..7), 24 for the stock. */
export function dealOrder(dealSeed: number): number[] {
  return rng(dealSeed).shuffle(Array.from({ length: 52 }, (_, i) => i));
}

/** Deal a game from a deal seed (not the puzzle seed: see index.ts for how those relate). */
export function dealFrom(dealSeed: number, draw: 1 | 3, seed = dealSeed, variant = draw === 1 ? 'draw1' : 'draw3'): KPuzzle {
  const order = dealOrder(dealSeed);
  const tab: number[][] = [];
  let k = 0;
  for (let c = 0; c < 7; c++) {
    tab.push(order.slice(k, k + c + 1));
    k += c + 1;
  }
  return { seed, variant, draw, deal: dealSeed, tab, stock: order.slice(28) };
}
