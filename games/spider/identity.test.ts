import { describe, expect, it } from 'vitest';
import { rng } from '../core/prng';
import { COLS, DEALS } from './rules';
import { dealFor, deck } from './deal';
import type { Suits } from './deal';
import logic, { LISTS } from './index';
import {
  RUN, VALUES, canDeal, cardCounts, describeMove, hasAnyMove, initialState, play, rankOf, restartState, scoreOf, suitOf, targets, undoLast, valueBoard,
} from './rules';
import type { Action, Board, SpiderState } from './rules';
import { Hinter, TIERS, genCodes, solveFrom, unpack } from './solver';
import { SUITS_OF } from './testkit';

const c = (suit: number, rank: number, copy = 0) => copy * VALUES + suit * 13 + rank;
const blank = (): SpiderState => ({ cols: Array.from({ length: COLS }, () => []), down: new Array<number>(COLS).fill(0), stock: DEALS, found: [], moves: 0, hints: 0, undo: [] });

/** The deck function before identities existed: values only. The reference for "every deal is the same deal". */
function oldDeck(suits: Suits): number[] {
  const out: number[] = [];
  const copies = 8 / suits;
  for (let s = 0; s < suits; s++) for (let k = 0; k < copies; k++) for (let r = 0; r < 13; r++) out.push(s * 13 + r);
  return out;
}
function oldDealFor(dealSeed: number, suits: Suits) {
  const cards = rng(dealSeed).shuffle(oldDeck(suits));
  const cols: number[][] = [];
  let at = 0;
  for (let i = 0; i < COLS; i++) {
    const n = i < 4 ? 6 : 5;
    cols.push(cards.slice(at, at + n));
    at += n;
  }
  return { cols, stock: cards.slice(at, at + DEALS * 10) };
}

describe('card codes', () => {
  it('decode as copy * 52 + suit * 13 + rank', () => {
    const x = c(3, 11, 1);
    expect(x % VALUES).toBe(3 * 13 + 11);
    expect(suitOf(x)).toBe(3);
    expect(rankOf(x)).toBe(11);
    expect(suitOf(c(1, 0, 7))).toBe(1);
  });

  it.each([1, 2, 4] as Suits[])('%i suits: the deck holds 104 unique codes whose values are the old deck, in order', (suits) => {
    const d = deck(suits);
    expect(d).toHaveLength(104);
    expect(new Set(d).size).toBe(104);
    expect(d.map((x) => x % VALUES)).toEqual(oldDeck(suits));
  });

  it.each([1, 2, 4] as Suits[])('%i suits: dealFor gives the same deal as before, modulo identity', (suits) => {
    for (const seed of [1, 2, 3, 17, 48213, 99999, 4294967295, ...LISTS[`s${suits}`]!.seeds.slice(0, 5)]) {
      const now = dealFor(seed, suits);
      const was = oldDealFor(seed, suits);
      expect(now.cols.map((col) => col.map((x) => x % VALUES))).toEqual(was.cols);
      expect(now.stock.map((x) => x % VALUES)).toEqual(was.stock);
      expect(new Set([...now.cols.flat(), ...now.stock]).size).toBe(104);
    }
  });
});

describe('identity survives play', () => {
  it('a random game with undo keeps every card exactly once and undo restores identical codes', () => {
    for (const [v, suits] of [['s1', 1], ['s2', 2]] as [string, Suits][]) {
      const d = dealFor(LISTS[v]!.seeds[9]!, suits);
      const r = rng(5);
      let s = initialState(d.cols);
      const trail = [s];
      for (let i = 0; i < 300; i++) {
        const codes = genCodes(s);
        if (codes.length === 0) break;
        s = play(d.stock, s, unpack(r.pick(codes)))!;
        trail.push(s);
        const n = cardCounts(s, d.stock);
        expect(n.size).toBe(104);
        expect([...n.values()].every((x) => x === 1)).toBe(true);
      }
      for (let i = trail.length - 2; i >= 0 && s.undo.length > 0; i--) {
        s = undoLast(s)!;
        expect({ cols: s.cols, down: s.down, stock: s.stock, found: s.found }).toEqual({ cols: trail[i]!.cols, down: trail[i]!.down, stock: trail[i]!.stock, found: trail[i]!.found });
      }
    }
  });

  it('found keeps the codes of a finished run, King first, and undo returns them in that order', () => {
    const s = blank();
    // the run's cards are of different copies, as they are in a 1-suit deal
    const run = Array.from({ length: 12 }, (_, i) => c(0, 12 - i, (i * 3) % 8));
    s.cols[0] = [c(2, 4), ...run];
    s.down[0] = 1;
    s.cols[1] = [c(1, 9), c(0, 0, 5)];
    s.down[1] = 1;
    const n = play([], s, { kind: 'move', from: 1, idx: 1, to: 0 })!;
    expect(n.found).toEqual([[...run, c(0, 0, 5)]]);
    expect(n.cols[1]).toEqual([c(1, 9)]);
    expect(n.down[1]).toBe(0);
    const back = undoLast(n)!;
    expect(back.cols).toEqual(s.cols);
    expect(back.found).toEqual([]);
  });

  it('a deal that completes two runs and flips under both undoes to the identical codes', () => {
    const s = blank();
    for (let i = 0; i < COLS; i++) s.cols[i] = [c(3, 2, i % 2), c(3, 3, 2)];
    s.down.fill(1);
    const runA = Array.from({ length: 12 }, (_, i) => c(0, 12 - i, i % 8));
    const runB = Array.from({ length: 12 }, (_, i) => c(1, 12 - i, (i + 1) % 8));
    s.cols[2] = [c(2, 5), c(2, 6), ...runA];
    s.down[2] = 2;
    s.cols[7] = [c(2, 8), ...runB];
    s.down[7] = 1;
    const row = Array.from({ length: 10 }, () => c(3, 1, 6));
    row[2] = c(0, 0, 4);
    row[7] = c(1, 0, 3);
    const stock = [...row, ...Array.from({ length: 40 }, () => c(3, 0))];
    const n = play(stock, s, { kind: 'deal' })!;
    expect(n.found).toEqual([[...runA, c(0, 0, 4)], [...runB, c(1, 0, 3)]]);
    expect(n.cols[2]).toEqual([c(2, 5), c(2, 6)]);
    expect(n.down[2]).toBe(1); // the card under the run turned over
    expect(n.down[7]).toBe(0);
    const back = undoLast(n)!;
    expect(back.cols).toEqual(s.cols);
    expect(back.down).toEqual(s.down);
    expect(back.found).toEqual([]);
    expect(back.stock).toBe(5);
  });
});

describe('the solver searches on values', () => {
  it('finds the same line whether it is given codes or values', () => {
    const dealSeed = LISTS.s1!.seeds[2]!;
    const d = dealFor(dealSeed, 1);
    const tier = TIERS[Number(LISTS.s1!.tiers[2])]!;
    const byCode = solveFrom(initialState(d.cols), d.stock, tier)!;
    const byValue = solveFrom(initialState(d.cols.map((col) => col.map((x) => x % VALUES))), d.stock.map((x) => x % VALUES), tier)!;
    expect(byCode.actions).toEqual(byValue.actions);
  });
  it('does not mutate what it is given, and its line plays on the id board', () => {
    const dealSeed = LISTS.s1!.seeds[4]!;
    const d = dealFor(dealSeed, 1);
    const start = initialState(d.cols);
    const before = JSON.stringify(start);
    const r = solveFrom(start, d.stock, TIERS[Number(LISTS.s1!.tiers[4])]!)!;
    expect(JSON.stringify(start)).toBe(before);
    let s = start;
    for (const a of r.actions) s = play(d.stock, s, a)!;
    expect(s.found).toHaveLength(8);
  });
  it('the Hinter gives the same hints on an id board and its value board', () => {
    const d = dealFor(LISTS.s1!.seeds[3]!, 1);
    const s = initialState(d.cols);
    const a = new Hinter(d.stock).next(s);
    const b = new Hinter(d.stock.map((x) => x % VALUES)).next(valueBoard(s));
    expect(a).toEqual(b);
  });
});

describe('restartState', () => {
  it('puts the deal back, counts the restart as a move, keeps hints, drops undo', () => {
    const d = dealFor(LISTS.s2!.seeds[1]!, 2);
    let s = initialState(d.cols);
    for (let i = 0; i < 5; i++) s = play(d.stock, s, unpack(genCodes(s)[0] as number))!;
    s = { ...s, hints: 3 };
    const r = restartState(d.cols, s);
    expect(r).toEqual({ ...initialState(d.cols), moves: s.moves + 1, hints: 3 });
    expect(r.undo).toEqual([]);
    expect(logic.validate!(logic.generate(0, 's2'), r)).toBe(false); // sanity: a different puzzle's cards
  });
});

describe('hasAnyMove', () => {
  it('is true for a fresh deal and true when only a deal is left', () => {
    const d = dealFor(LISTS.s1!.seeds[0]!, 1);
    expect(hasAnyMove(initialState(d.cols))).toBe(true);
    const s = blank();
    for (let i = 0; i < COLS; i++) s.cols[i] = [c(0, 5)];
    // nothing builds on anything (all rank 6 needed), only the deal remains
    expect(hasAnyMove(s)).toBe(true);
    expect(hasAnyMove({ ...s, stock: 0 })).toBe(false);
  });
  it('ignores moving a whole face-up column to an empty column', () => {
    const s = blank();
    s.stock = 0;
    s.cols[0] = [c(0, 5)];
    s.cols[1] = [c(1, 9)];
    expect(hasAnyMove(s)).toBe(false); // single face-up cards: the only "moves" are whole columns to empty ones
    s.cols[2] = [c(1, 10)];
    expect(hasAnyMove(s)).toBe(true); // the 9 can go onto the 10
  });
  it('counts moving a face-up part off a face-down card into an empty column', () => {
    const s = blank();
    s.stock = 0;
    s.cols[0] = [c(2, 9), c(0, 5), c(0, 4)];
    s.down[0] = 1;
    expect(hasAnyMove(s)).toBe(true);
  });
  it('a stock with an empty column and fewer than ten cards on the table can still be dealt (no column could ever be filled)', () => {
    const s = blank();
    s.cols[0] = [c(0, 5)];
    expect(hasAnyMove(s)).toBe(true);
    expect(canDeal(s)).toBe(true);
    s.stock = 0;
    expect(hasAnyMove(s)).toBe(false);
  });
});

describe('scoreOf', () => {
  it('is 500 less the moves plus 100 a run', () => {
    expect(scoreOf({ moves: 0, found: [] })).toBe(500);
    expect(scoreOf({ moves: 143, found: [[], [], []] })).toBe(500 - 143 + 300);
  });
});

describe('describeMove', () => {
  it('reports a plain move, a flip, a completed run and a deal', () => {
    const s = blank();
    s.cols[0] = [c(2, 9), c(0, 5)];
    s.down[0] = 1;
    s.cols[1] = [c(1, 6)];
    const plain = describeMove([], s, { kind: 'move', from: 0, idx: 1, to: 1 })!;
    expect(plain).toEqual({ completes: false, flips: [0] });
    expect(describeMove([], s, { kind: 'move', from: 0, idx: 0, to: 1 })).toBeNull(); // face down

    const t = blank();
    t.cols[0] = [c(3, 3), ...Array.from({ length: 12 }, (_, i) => c(0, 12 - i))];
    t.down[0] = 1;
    t.cols[1] = [c(1, 9), c(0, 0, 2)];
    t.down[1] = 1;
    expect(describeMove([], t, { kind: 'move', from: 1, idx: 1, to: 0 })).toEqual({ completes: true, flips: [1, 0] });

    const d = blank();
    for (let i = 0; i < COLS; i++) d.cols[i] = [c(1, 12 - (i % 3))];
    d.cols[4] = [c(2, 1), ...Array.from({ length: 12 }, (_, i) => c(0, 12 - i))];
    d.down[4] = 1;
    const row = Array.from({ length: 10 }, (_, i) => c(1, 3, i));
    row[4] = c(0, 0, 1);
    const stock = [...row, ...Array.from({ length: 40 }, () => c(1, 3))];
    expect(describeMove(stock, d, { kind: 'deal' })).toEqual({ completes: true, flips: [4], dealt: row });
    expect(describeMove(stock, { ...d, stock: 0 }, { kind: 'deal' })).toBeNull();
  });
  it('does not touch the state it describes', () => {
    const d = dealFor(LISTS.s1!.seeds[0]!, 1);
    const s = initialState(d.cols);
    const before = JSON.stringify(s);
    const a: Action = { kind: 'deal' };
    describeMove(d.stock, s, a);
    expect(JSON.stringify(s)).toBe(before);
  });
});

/** The first legal column move of a dealt table. */
function firstMoveOf(p: ReturnType<typeof logic.generate>): Action {
  const s = logic.initialState(p);
  for (let f = 0; f < COLS; f++) for (const to of targets(s, f, s.cols[f]!.length - 1)) return { kind: 'move', from: f, idx: s.cols[f]!.length - 1, to };
  throw new Error('no move');
}

describe('validate (genVersion 2)', () => {
  const p = logic.generate(777, 's1');
  const fresh = () => JSON.parse(JSON.stringify(logic.initialState(p))) as SpiderState;
  it('accepts a played state after a JSON round trip', () => {
    let s = logic.initialState(p);
    const r = rng(2);
    for (let i = 0; i < 80; i++) {
      const codes = genCodes(s);
      if (!codes.length) break;
      s = play(p.stock, s, unpack(r.pick(codes)))!;
    }
    expect(logic.validate!(p, JSON.parse(JSON.stringify(s)))).toBe(true);
  });
  it('rejects a state whose cards are not each of the 104 codes once', () => {
    const a = fresh();
    a.cols[0]!.pop(); // a card missing
    expect(logic.validate!(p, a)).toBe(false);
    const b = fresh();
    b.cols[0]![0] = b.cols[1]![0]!; // a card twice
    expect(logic.validate!(p, b)).toBe(false);
    const v = fresh();
    v.cols = v.cols.map((col) => col.map((x) => x % VALUES)); // plain values: identical copies collapse
    expect(logic.validate!(p, v)).toBe(false);
  });
  it('rejects the genVersion 1 shape and bogus runs', () => {
    expect(logic.validate!(p, { ...fresh(), found: [0] })).toBe(false);
    const run = Array.from({ length: 13 }, (_, i) => c(0, 12 - i, i % 8));
    const bad = fresh();
    bad.found = [run.slice().reverse()]; // Ace to King
    expect(logic.validate!(p, bad)).toBe(false);
    expect(logic.validate!(p, { ...fresh(), found: [run.slice(1)] })).toBe(false);
  });
  it('rejects a state with a found run the table does not account for, and silly counts', () => {
    const s = fresh();
    expect(logic.validate!(p, { ...s, stock: 4 })).toBe(false); // cards missing for a deal
    expect(logic.validate!(p, { ...s, undo: [[1]] })).toBe(false); // a deal that never happened
    expect(logic.validate!(p, { ...s, undo: [[0, 0, 1, 0, 0, -1]] })).toBe(false); // from === to
    expect(logic.validate!(p, { ...s, undo: [[0, 0, 1, 1, 2, -1]] })).toBe(false);
    expect(logic.validate!(p, { ...s, undo: [[0, 0, 1, 1, 0, 3]] })).toBe(false); // a run left, none was found
    // a move entry is accepted when it can be reversed on this board, and only then
    const a = firstMoveOf(p);
    const moved = play(p.stock, logic.initialState(p), a)!;
    expect(logic.validate!(p, JSON.parse(JSON.stringify(moved)))).toBe(true);
    expect(logic.validate!(p, { ...s, undo: [[0, 0, 1, 1, 0, -1]] })).toBe(false);
  });
});

describe('state size', () => {
  it('a late-game state (200 undo entries, 7 runs done) serialises under 20 KB, worst-case codes', () => {
    const d = dealFor(LISTS.s1!.seeds[6]!, 1);
    const sol = solveFrom(initialState(d.cols), d.stock, TIERS[Number(LISTS.s1!.tiers[6])]!)!;
    let s = initialState(d.cols);
    let late: SpiderState | null = null;
    for (const a of sol.actions) {
      s = play(d.stock, s, a)!;
      if (s.found.length === 7 && !late) late = s;
    }
    expect(late).not.toBeNull();
    // real undo history is at most 200 entries; pad to the cap with the widest entries a deal can write
    const widest = [1, ...Array.from({ length: 10 }, (_, i) => i * 8 + 7)];
    const padded: SpiderState = { ...late!, undo: Array.from({ length: 200 }, () => widest) };
    expect(padded.found).toHaveLength(7);
    expect(JSON.stringify(padded).length).toBeLessThan(20_000);
    expect(JSON.stringify(late).length).toBeLessThan(20_000);
    expect(SUITS_OF.s1).toBe(1);
    expect(RUN).toBe(13);
    expect(Object.keys(padded.found[0]!)).toHaveLength(13);
    expect(valueBoard(padded as Board).found[0]).toHaveLength(13);
  });
});
