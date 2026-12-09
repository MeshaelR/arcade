import { describe, expect, it } from 'vitest';
import { dealFor } from './deal';
import { LISTS } from './index';
import { canDeal, canDealStrict, initialState, isWon, play } from './rules';
import type { SpiderState } from './rules';
import { Hinter, boardKey } from './solver';
import { SUITS_OF } from './testkit';

/** Press Hint and do what it says, over and over, the way a player who only follows hints would. */
function follow(variant: string, at: number, cap: number) {
  const list = LISTS[variant]!;
  const dealSeed = list.seeds[at]!;
  const d = dealFor(dealSeed, SUITS_OF[variant]!);
  const hinter = new Hinter(d.stock);
  let s: SpiderState = initialState(d.cols);
  const seen = new Set<string>();
  let presses = 0;
  while (!isWon(s) && presses < cap) {
    const k = boardKey(s);
    if (seen.has(k)) return { won: false, repeated: true, presses };
    seen.add(k);
    const a = hinter.next(s);
    if (!a) return { won: false, repeated: false, stuck: true, presses };
    presses++;
    const n = play(d.stock, s, a);
    expect(n, `hint ${JSON.stringify(a)} was illegal on deal ${dealSeed}`).not.toBeNull();
    s = n!;
  }
  return { won: isWon(s), repeated: false, presses };
}

describe('Hint', () => {
  it('s1: following Hint alone wins, and never revisits a board', () => {
    const list = LISTS.s1!;
    for (let i = 0; i < 6; i++) {
      const r = follow('s1', Math.floor((i * list.seeds.length) / 6), 400);
      expect(r.repeated).toBe(false);
      expect(r.won).toBe(true);
    }
  });

  it.each(['s2', 's4'])('%s: following Hint alone wins, and never revisits a board', (v) => {
    const list = LISTS[v]!;
    for (let i = 0; i < 4; i++) {
      const r = follow(v, Math.floor((i * list.seeds.length) / 4), 600);
      expect(r.repeated).toBe(false);
      expect(r.won).toBe(true);
    }
  }, 120_000);

  it('serves the same winning line again when asked twice from one board', () => {
    const d = dealFor(LISTS.s1!.seeds[3]!, 1);
    const s = initialState(d.cols);
    const h = new Hinter(d.stock);
    expect(h.next(s)).toEqual(h.next(s));
  });
});

describe('the endgame deal', () => {
  it('the solver searches with the strict rule (lists and lines unchanged), but a hint still offers a deal that is legal only by the exception', () => {
    const c = (rank: number, copy = 0) => copy * 52 + rank;
    const b = { cols: Array.from({ length: 10 }, () => [] as number[]), down: new Array<number>(10).fill(0), stock: 1, found: [] as number[][] };
    b.cols[0] = [c(12), c(11), c(10)];
    const stock = Array.from({ length: 50 }, (_, i) => c(i % 13, 1 + (i % 7)));
    expect(canDealStrict(b)).toBe(false);
    expect(canDeal(b)).toBe(true);
    expect(new Hinter(stock).next(b)).toEqual({ kind: 'deal' });
  });
});
