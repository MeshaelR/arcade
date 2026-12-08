import { expect } from 'vitest';
import { dealFor } from './deal';
import type { Suits } from './deal';
import { LISTS } from './index';
import { initialState, isWon, play } from './rules';
import type { Action, SpiderState } from './rules';
import { TIERS, solveFrom } from './solver';

export const SUITS_OF: Record<string, Suits> = { s1: 1, s2: 2, s4: 4 };

/** Replay a solution through the real rules: every action must be legal and the last must win. */
export function replay(dealSeed: number, suits: Suits, actions: Action[]): SpiderState {
  const d = dealFor(dealSeed, suits);
  let s = initialState(d.cols);
  for (const a of actions) {
    const n = play(d.stock, s, a);
    expect(n, `illegal action ${JSON.stringify(a)} at move ${s.moves} of deal ${dealSeed}`).not.toBeNull();
    s = n!;
  }
  return s;
}

/** The solver wins `count` deals spread evenly over a variant's list, at the tier the list recorded. */
export function checkSample(variant: string, count: number): number {
  const list = LISTS[variant]!;
  const suits = SUITS_OF[variant]!;
  let longest = 0;
  for (let i = 0; i < count; i++) {
    const at = Math.floor((i * list.seeds.length) / count);
    const dealSeed = list.seeds[at]!;
    const d = dealFor(dealSeed, suits);
    const start = initialState(d.cols);
    const r = solveFrom(start, d.stock, TIERS[Number(list.tiers[at])]!);
    expect(r, `solver lost deal ${dealSeed} (${variant}, tier ${list.tiers[at]})`).not.toBeNull();
    const end = replay(dealSeed, suits, r!.actions);
    expect(isWon(end)).toBe(true);
    longest = Math.max(longest, JSON.stringify(end).length);
  }
  return longest;
}
