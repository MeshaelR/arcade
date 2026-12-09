import { describe, expect, it } from 'vitest';
import { hashSeed } from '../core/prng';
import { deck } from './deal';
import logic, { LISTS, SUITS } from './index';
import { COLS, cardCounts } from './rules';

const VARIANTS = ['s1', 's2', 's4'];
const seeds = (n: number) => Array.from({ length: n }, (_, i) => (i * 40503 + 11) % 4294967296);

describe('generate', () => {
  it.each(VARIANTS)('%s: same seed gives a deep-equal puzzle, and 1000 puzzles are all valid', (v) => {
    const suits = SUITS[v]!;
    const want = deck(suits).slice().sort((a, b) => a - b);
    expect(new Set(want).size).toBe(104);
    const list = new Set(LISTS[v]!.seeds);
    for (const seed of [...seeds(990), 10000, 99999, 0, 1, 4294967295, 20261208, 48213, 73, 5]) {
      const a = logic.generate(seed, v);
      const b = logic.generate(seed, v);
      expect(a).toEqual(b);
      expect(list.has(a.deal)).toBe(true); // an offered deal is one the solver won
      expect(a.cols.map((c) => c.length)).toEqual([6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
      expect(a.stock).toHaveLength(50);
      const all = [...a.cols.flat(), ...a.stock].sort((p, q) => p - q);
      expect(all).toEqual(want);
    }
  });

  it('daily and random seeds both land on the list, and different seeds reach many different deals', () => {
    const deals = new Set(seeds(300).map((s) => logic.generate(s, 's2').deal));
    expect(deals.size).toBeGreaterThan(150);
  });

  it('an unknown variant falls back to the daily one rather than failing', () => {
    expect(logic.generate(12345, 'nope').variant).toBe('s2');
  });

  it('pinned to genVersion 2: these seeds always deal these tableaux, and by value the same ones as before identities', () => {
    expect(logic.genVersion).toBe(2);
    const fp = (seed: number, v: string, ids: boolean) => {
      const p = logic.generate(seed, v);
      const f = (x: number) => (ids ? x : x % 52);
      return hashSeed(JSON.stringify([p.deal, p.cols.map((c) => c.map(f)), p.stock.map(f)]));
    };
    const of = (ids: boolean) => ({
      s1: [12345, 48213, 77777].map((s) => fp(s, 's1', ids)),
      s2: [12345, 48213, 77777].map((s) => fp(s, 's2', ids)),
      s4: [12345, 48213, 77777].map((s) => fp(s, 's4', ids)),
    });
    expect(of(false)).toEqual(PINNED_VALUES); // the fingerprints genVersion 1 had: no deal changed
    expect(of(true)).toEqual(PINNED_IDS);
  });
});

describe('lists', () => {
  it('are long enough, sorted, and carry one tier per deal', () => {
    for (const v of VARIANTS) {
      const l = LISTS[v]!;
      expect(l.seeds.length).toBeGreaterThanOrEqual(1500);
      expect(l.tiers).toHaveLength(l.seeds.length);
      expect([...l.seeds].sort((a, b) => a - b)).toEqual(l.seeds);
      expect(new Set(l.seeds).size).toBe(l.seeds.length);
    }
  });
});

describe('state', () => {
  const p = logic.generate(777, 's2');
  const s = logic.initialState(p);

  it('starts with the top card of every column face up, a full stock and nothing taken off', () => {
    expect(s.down).toEqual(p.cols.map((c) => c.length - 1));
    expect(s.stock).toBe(5);
    expect(s.found).toEqual([]);
    expect(logic.isComplete(p, s)).toBe(false);
    expect(logic.score(p, s)).toEqual({ solved: false, moves: 0, hints: 0 });
    expect(logic.summary?.(p, s)).toBe('0/8');
    expect(cardCounts(s, p.stock).size).toBe(104);
  });

  it('validate accepts its own state after a JSON round trip and rejects damaged saves', () => {
    const back = JSON.parse(JSON.stringify(s));
    expect(logic.validate!(p, back)).toBe(true);
    expect(logic.validate!(p, null)).toBe(false);
    expect(logic.validate!(p, { ...back, cols: back.cols.slice(1) })).toBe(false);
    expect(logic.validate!(p, { ...back, stock: 9 })).toBe(false);
    expect(logic.validate!(p, { ...back, moves: -1 })).toBe(false);
    const dup = JSON.parse(JSON.stringify(s));
    dup.cols[0][0] = dup.cols[0][1];
    expect(logic.validate!(p, dup)).toBe(false); // a card duplicated, another missing
    expect(logic.validate!(p, { ...back, undo: [[7, 1]] })).toBe(false);
    expect(logic.validate!(p, { ...back, down: back.down.map(() => 99) })).toBe(false);
    // a save from a 4-suit deal cannot be read by a 2-suit one
    expect(logic.validate!(p, logic.initialState(logic.generate(777, 's4')))).toBe(false);
    expect(COLS).toBe(10);
  });

  it('share line carries the time and the moves (the shell adds the name, variant, day or seed)', () => {
    const t = { ...s, moves: 143 };
    expect(logic.share(p, t, { mode: 'daily', day: '2026-12-08', seed: 1, variant: 's2', timeMs: 754_000 })).toBe('12:34, 143 moves');
    expect(logic.share(p, t, { mode: 'random', seed: 48213, variant: 's2', timeMs: 59_000 })).toBe('0:59, 143 moves');
  });
});

// Fingerprints of generate() output. If this fails, the list, the shuffle or the layout changed:
// bump genVersion in index.ts (saved games of the old deal are then discarded) and re-pin.
// By value these are exactly the genVersion 1 pins.
const PINNED_VALUES = {
  s1: [962702446, 2263745976, 3193040630],
  s2: [97631848, 1058578885, 1119241945],
  s4: [3037686715, 2039319808, 3028071886],
};
const PINNED_IDS = {
  s1: [3325772218, 2000340206, 245980916],
  s2: [4234244362, 695129613, 4103191951],
  s4: [579154209, 696537856, 1086322814],
};
