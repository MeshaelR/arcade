import { describe, expect, it } from 'vitest';
import { dealFor } from '../../../../games/spider/deal';
import type { Suits } from '../../../../games/spider/deal';
import winnable from '../../../../games/spider/winnable.json';
import { initialState, play } from '../../../../games/spider/rules';
import { TIERS, solveFrom } from '../../../../games/spider/solver';
import { STRIP, layout } from './layout';

// Table sizes the game really gets inside the shell (random-puzzle bar showing, the tallest case):
// 390x844 -> 390 x ~648, 360x640 -> 360 x ~444, 430x932 -> 430 x ~736.
const SIZES = [
  { name: '390x844', w: 390, h: 648, maxLen: 18 },
  { name: '430x932', w: 430, h: 736, maxLen: 18 },
  { name: '360x640', w: 360, h: 444, maxLen: 15 },
];
const LISTS = winnable as Record<string, { seeds: number[]; tiers: string }>;

// Whole games the solver plays, replayed once and measured at every size.
const games: { suits: Suits; boards: ReturnType<typeof initialState>[] }[] = [];
function boardsOf(): typeof games {
  if (games.length) return games;
  for (const [v, suits] of [['s1', 1], ['s2', 2], ['s4', 4]] as [string, Suits][]) {
    for (const at of [7, 400]) {
      const d = dealFor(LISTS[v]!.seeds[at]!, suits);
      const sol = solveFrom(initialState(d.cols), d.stock, TIERS[Number(LISTS[v]!.tiers[at])]!)!;
      let s = initialState(d.cols);
      const boards = [s];
      for (const a of sol.actions) boards.push((s = play(d.stock, s, a)!));
      games.push({ suits, boards });
    }
  }
  return games;
}

describe('card table layout', () => {
  it.each(SIZES)('$name: nothing ever needs scrolling, and columns up to $maxLen cards keep 28 px strips', ({ w, h, maxLen }) => {
    let worst = Infinity;
    let longest = 0;
    for (const g of boardsOf()) {
      for (const s of g.boards) {
        const L = layout(w, h, s.cols, s.down);
        expect(L.tallest).toBeLessThanOrEqual(h);
        expect(L.cardW).toBeGreaterThanOrEqual(30);
        s.cols.forEach((col, c) => {
          longest = Math.max(longest, col.length);
          if (col.length > maxLen) return;
          for (let i = s.down[c]!; i + 1 < col.length; i++) worst = Math.min(worst, L.ys[c]![i + 1]! - L.ys[c]![i]!);
        });
      }
    }
    expect(longest).toBeGreaterThan(14);
    expect(worst).toBeGreaterThanOrEqual(STRIP);
  }, 120_000);
});
