// Spider's deal for the specs. games/spider/index.ts imports winnable.json, which Playwright's loader cannot import,
// so this reads the list from disk and repeats dealSeedFor (the server validates every save the specs write).
import { readFileSync } from 'node:fs';
import { rng } from '../games/core/prng';
import { dealFor } from '../games/spider/deal';
import type { Suits } from '../games/spider/deal';

const LISTS = JSON.parse(readFileSync(new URL('../games/spider/winnable.json', import.meta.url), 'utf8')) as Record<string, { seeds: number[] }>;
const SUITS: Record<string, Suits> = { s1: 1, s2: 2, s4: 4 };

export const GEN_VERSION = 2;
export function spiderDeal(seed: number, variant: string) {
  const v = variant in SUITS ? variant : 's2';
  const list = (LISTS[v] ?? (LISTS.s2 as { seeds: number[] })).seeds;
  const deal = list[rng(seed >>> 0).int(list.length)] as number;
  const d = dealFor(deal, SUITS[v] as Suits);
  return { seed, variant: v, suits: SUITS[v] as Suits, deal, cols: d.cols, stock: d.stock };
}
