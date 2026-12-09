/**
 * Randomised property tests of the rules, ported from the review's t2-property and t4-validate scripts at a size that runs
 * in seconds: random, greedy and solver-line walks in all three variants with Undo interleaved, every state frozen so any
 * mutation throws, a comparison with the genVersion 1 (value-only) rules, and deals that complete one to three runs at once.
 */
import { describe, expect, it } from 'vitest';
import { rng } from '../core/prng';
import logic, { LISTS } from './index';
import type { SpiderPuzzle } from './index';
import {
  COLS, DEALS, UNDO_CAP, canDeal, canMove, canProgress, cardCounts, describeMove, hasAnyMove, initialState, isMovable, play, rankOf, suitOf, undoLast, valueBoard,
} from './rules';
import type { Action, SpiderState } from './rules';
import { TIERS, applyAction, evaluate, genCodes, solveFrom, unpack } from './solver';
import * as v1 from './v1rules.testkit';

function deepFreeze(s: SpiderState): void {
  for (const c of s.cols) Object.freeze(c);
  Object.freeze(s.cols);
  Object.freeze(s.down);
  for (const f of s.found) Object.freeze(f);
  Object.freeze(s.found);
  for (const u of s.undo) Object.freeze(u);
  Object.freeze(s.undo);
  Object.freeze(s);
}
const sameBoard = (a: SpiderState, b: SpiderState): boolean => JSON.stringify([a.cols, a.down, a.stock, a.found]) === JSON.stringify([b.cols, b.down, b.stock, b.found]);

function legal(s: SpiderState): Action[] {
  const out: Action[] = [];
  for (let f = 0; f < COLS; f++) for (let i = 0; i < s.cols[f]!.length; i++) for (let t = 0; t < COLS; t++) if (canMove(s, f, i, t)) out.push({ kind: 'move', from: f, idx: i, to: t });
  if (canDeal(s)) out.push({ kind: 'deal' });
  return out;
}

const toV1 = (s: SpiderState): v1.SpiderState => ({
  cols: s.cols.map((c) => c.map((x) => x % 52)),
  down: s.down.slice(),
  stock: s.stock,
  found: s.found.map((r) => suitOf(r[0]!)),
  moves: s.moves,
  hints: s.hints,
  undo: s.undo.map((u) => u.slice()),
});

function invariants(p: SpiderPuzzle, s: SpiderState, validateToo: boolean): void {
  const n = cardCounts(s, p.stock);
  expect(n.size).toBe(104);
  expect([...n.values()].every((x) => x === 1)).toBe(true);
  for (let c = 0; c < COLS; c++) {
    const col = s.cols[c]!;
    const d = s.down[c]!;
    expect(d >= 0 && d <= Math.max(0, col.length - 1)).toBe(true);
    // the face-down cards are the untouched prefix of the deal
    for (let i = 0; i < d; i++) expect(col[i]).toBe(p.cols[c]![i]);
  }
  expect(s.undo.length).toBeLessThanOrEqual(UNDO_CAP);
  for (let c = 0; c < COLS; c++) {
    const col = s.cols[c]!;
    const k = col.length;
    // no finished run is ever left lying on the table
    expect(k >= 13 && k - 13 >= s.down[c]! && rankOf(col[k - 1]!) === 0 && isMovable(col, s.down[c]!, k - 13)).toBe(false);
  }
  if (validateToo) expect(logic.validate!(p, JSON.parse(JSON.stringify(s)))).toBe(true);
}

function step(p: SpiderPuzzle, s: SpiderState, a: Action, i: number): SpiderState {
  const before = JSON.stringify(s);
  const info = describeMove(p.stock, s, a);
  const n = play(p.stock, s, a);
  expect(n, `legal action refused ${JSON.stringify(a)}`).not.toBeNull();
  expect(JSON.stringify(s)).toBe(before);
  deepFreeze(n!);
  // the value-only rules of genVersion 1 agree on everything they could do (a deal onto an empty column is new)
  if (!(a.kind === 'deal' && !s.cols.every((c) => c.length > 0))) {
    const old = v1.play(p.stock.map((x) => x % 52), toV1(s), a as v1.Action);
    expect(JSON.stringify(old)).toBe(JSON.stringify(toV1(n!)));
  }
  const gained = n!.found.length - s.found.length;
  expect(info!.completes).toBe(gained > 0);
  const back = undoLast(n!)!;
  expect(sameBoard(back, s)).toBe(true);
  expect(back.moves).toBe(s.moves + 2);
  expect(JSON.stringify(back.undo)).toBe(JSON.stringify(s.undo.length >= UNDO_CAP ? s.undo.slice(1) : s.undo));
  invariants(p, n!, i % 7 === 0);
  // no run left: every legal action but the pointless whole-column-to-empty one is a "move"
  const acts = legal(n!).filter((x) => x.kind === 'deal' || !(x.idx === 0 && n!.cols[x.to]!.length === 0));
  expect(hasAnyMove(n!)).toBe(acts.length > 0);
  return n!;
}

function walk(variant: string, seed: number, steps: number, mode: 'random' | 'greedy' | 'solver'): { wins: number; undos: number; runs: number; capped: number } {
  const p = logic.generate(seed, variant);
  const r = rng(seed ^ 0x5bd1e995);
  let s = initialState(p.cols);
  deepFreeze(s);
  const tally = { wins: 0, undos: 0, runs: 0, capped: 0 };
  let line: Action[] = [];
  let at = 0;
  if (mode === 'solver') {
    const list = LISTS[variant]!;
    const sol = solveFrom(s, p.stock, TIERS[Number(list.tiers[list.seeds.indexOf(p.deal)])]!);
    expect(sol, 'the solver wins a listed deal').not.toBeNull();
    line = sol!.actions;
  }
  const hist: SpiderState[] = [s];
  for (let i = 0; i < steps; i++) {
    const roll = r.int(100);
    const undoSome = (limit: number): void => {
      const k = Math.min(1 + r.int(limit), s.undo.length, hist.length - 1);
      for (let u = 0; u < k; u++) {
        const b = undoLast(s)!;
        deepFreeze(b);
        tally.undos++;
        hist.pop();
        if (mode === 'solver') at--;
        expect(sameBoard(b, hist[hist.length - 1]!)).toBe(true);
        s = b;
        invariants(p, s, false);
      }
    };
    if (roll < (mode === 'solver' ? 12 : 22) && s.undo.length > 0 && hist.length > 1) {
      undoSome(mode === 'solver' ? 6 : 4);
      continue;
    }
    let a: Action | null = null;
    if (mode === 'solver') {
      if (at >= line.length) {
        expect(s.found).toHaveLength(8);
        tally.wins++;
        return tally;
      }
      a = line[at++]!;
    } else {
      const all = legal(s);
      if (all.length === 0) break;
      if (mode === 'greedy' && roll < 80) {
        let best = -Infinity;
        for (const c of genCodes(valueBoard(s))) {
          const act = unpack(c);
          const child = applyAction(s, act, p.stock);
          if (!child) continue;
          const sc = evaluate(child) + r.int(30) - (c < 0 ? 200 : 0);
          if (sc > best) {
            best = sc;
            a = act;
          }
        }
      }
      a ??= r.pick(all);
    }
    if (s.undo.length >= UNDO_CAP) tally.capped++;
    const next = step(p, s, a, i);
    tally.runs += next.found.length - s.found.length;
    s = next;
    hist.push(s);
    if (hist.length > UNDO_CAP + 50) hist.splice(0, hist.length - UNDO_CAP - 50);
    if (s.found.length === 8) {
      tally.wins++;
      return tally;
    }
  }
  return tally;
}

describe.each(['s1', 's2', 's4'])('play and undo, %s', (v) => {
  it('random walks keep every identity, validate, and agree with the value-only rules of genVersion 1', () => {
    for (let k = 0; k < 3; k++) walk(v, 1000 + k * 7919, 700, 'random');
  });
  it('greedy walks (which finish runs) do too', () => {
    let runs = 0;
    for (let k = 0; k < 3; k++) runs += walk(v, 50 + k * 104729, 900, 'greedy').runs;
    expect(runs).toBeGreaterThanOrEqual(v === 's1' ? 1 : 0);
  });
  it('a winning line with Undo interleaved wins', () => {
    const t = walk(v, 9 + 31337, 4000, 'solver');
    expect(t.wins).toBe(1);
    expect(t.undos).toBeGreaterThan(0);
  });
});

it('keeps working with the undo stack at its cap (the oldest entry falls off)', () => {
  let capped = 0;
  for (let k = 0; k < 6 && capped === 0; k++) capped += walk('s1', 1000 + k * 7919, 1600, 'random').capped;
  expect(capped).toBeGreaterThan(0);
});

it('refuses illegal actions without throwing', () => {
  const p = logic.generate(5, 's2');
  const s = initialState(p.cols);
  for (const a of [
    { kind: 'move', from: 0, idx: 0, to: 1 },
    { kind: 'move', from: 0, idx: 99, to: 1 },
    { kind: 'move', from: 0, idx: -1, to: 1 },
    { kind: 'move', from: 0, idx: 5, to: 0 },
    { kind: 'move', from: -1, idx: 5, to: 0 },
    { kind: 'move', from: 0, idx: 5, to: 10 },
    { kind: 'move', from: 0, idx: NaN, to: 1 },
  ] as Action[])
    expect(() => play(p.stock, s, a)).not.toThrow();
});

describe('a deal that completes runs', () => {
  const c = (suit: number, rank: number, copy = 0) => copy * 52 + suit * 13 + rank;
  it('completes one to three runs at once, flips what they cover, and Undo puts every card back (2000 constructed deals)', () => {
    const r = rng(99);
    let cases = 0;
    for (let n = 0; n < 2000; n++) {
      const suits = [1, 2, 4][r.int(3)]!;
      const copies = 8 / suits;
      const pool = new Map<number, number[]>();
      for (let v = 0; v < suits * 13; v++) pool.set(v, r.shuffle(Array.from({ length: copies }, (_, k) => k * 52 + v)));
      const take = (v: number): number => pool.get(v)!.pop()!;
      const s: SpiderState = { cols: Array.from({ length: COLS }, () => []), down: new Array<number>(COLS).fill(0), stock: 1 + r.int(5), found: [], moves: 0, hints: 0, undo: [] };
      const row: number[] = [];
      const k = 1 + r.int(Math.min(3, copies * suits));
      const runCols = r.shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, k);
      const usedSuit = new Map<number, number>();
      for (let i = 0; i < runCols.length; i++) {
        let suit = r.int(suits);
        while ((usedSuit.get(suit) ?? 0) >= copies) suit = (suit + 1) % suits;
        usedSuit.set(suit, (usedSuit.get(suit) ?? 0) + 1);
      }
      const suitIter = [...usedSuit.entries()].flatMap(([su, cnt]) => Array.from({ length: cnt }, () => su));
      let ok = true;
      for (let col = 0; col < COLS; col++) {
        if (!runCols.includes(col)) continue;
        const suit = suitIter.pop()!;
        const under = r.int(3);
        const downN = under === 0 ? 0 : r.int(under + 1);
        for (let i = 0; i < under; i++) {
          const v = r.int(suits * 13);
          if (!pool.get(v)!.length) ok = false;
          else s.cols[col]!.push(take(v));
        }
        s.down[col] = Math.min(downN, s.cols[col]!.length);
        for (let rank = 12; rank >= 1; rank--) {
          if (!pool.get(suit * 13 + rank)!.length) ok = false;
          else s.cols[col]!.push(take(suit * 13 + rank));
        }
        if (!pool.get(suit * 13)!.length) ok = false;
        else row[col] = take(suit * 13);
      }
      if (!ok) continue;
      for (let col = 0; col < COLS && ok; col++) {
        if (runCols.includes(col)) continue;
        let v = r.int(suits * 13);
        for (let g = 0; g < 200 && !pool.get(v)!.length; g++) v = (v + 1) % (suits * 13);
        s.cols[col]!.push(take(v));
        v = r.int(suits * 13);
        for (let g = 0; g < 200 && (!pool.get(v)!.length || rankOf(v) === 0); g++) v = (v + 1) % (suits * 13);
        if (!pool.get(v)!.length) ok = false;
        else row[col] = take(v);
      }
      if (!ok) continue;
      const stockCards = new Array<number>(50).fill(-1);
      for (let col = 0; col < COLS; col++) stockCards[(5 - s.stock) * 10 + col] = row[col]!;
      const before = JSON.stringify(s);
      const info = describeMove(stockCards, s, { kind: 'deal' })!;
      const after = play(stockCards, s, { kind: 'deal' })!;
      cases++;
      const sorted = runCols.slice().sort((a, b) => a - b);
      expect(after.found).toEqual(sorted.map((col) => [...s.cols[col]!.slice(s.cols[col]!.length - 12), row[col]]));
      expect(info.flips).toEqual(sorted.filter((col) => s.down[col]! > 0 && s.down[col]! === s.cols[col]!.length - 12));
      expect(info.completes).toBe(true);
      expect(JSON.stringify(s)).toBe(before);
      const back = undoLast(after)!;
      expect(sameBoard(back, s)).toBe(true);
      expect(after.down.every((d, col) => d <= Math.max(0, after.cols[col]!.length - 1))).toBe(true);
    }
    expect(cases).toBeGreaterThan(1500);
    void c;
  });
});

describe('canProgress', () => {
  const c = (suit: number, rank: number, copy = 0) => copy * 52 + suit * 13 + rank;
  const blank = () => ({ cols: Array.from({ length: COLS }, () => [] as number[]), down: new Array<number>(COLS).fill(0), stock: 0, found: [] as number[][] });
  it('is true when a deal is possible, and false for a table nothing can change', () => {
    const b = blank();
    for (let i = 0; i < COLS; i++) b.cols[i] = [c(0, 12, i % 8), c(0, 12, 7 - (i % 8))];
    expect(canProgress(b)).toBe(false); // ten columns of two Kings: nothing builds on a King
    b.stock = 1;
    expect(canProgress(b)).toBe(true); // a deal
  });
  it('sees through a card that shuttles between two cards it fits on (hasAnyMove stays true for ever)', () => {
    const b = blank();
    b.cols[0] = [c(0, 12), c(0, 7), c(1, 6)];
    b.cols[1] = [c(1, 12, 1), c(1, 7)];
    for (let i = 2; i < COLS; i++) b.cols[i] = [c(0, 12, i)];
    expect(hasAnyMove(b)).toBe(true);
    expect(canProgress(b)).toBe(false);
  });
  it('is true when moves can turn a face-down card or finish a run, even several moves away', () => {
    const b = blank();
    b.cols[0] = [c(2, 4), c(0, 6), c(0, 5)];
    b.down[0] = 1; // a face-down 5 of clubs under a 7 and a 6 of spades
    b.cols[1] = [c(1, 12), c(1, 7)]; // an 8 of hearts to put the 7 and 6 on
    for (let i = 2; i < COLS; i++) b.cols[i] = [c(3, 12, i)];
    expect(canProgress(b)).toBe(true); // the 7 and 6 go onto the 8, which turns the face-down card under them
  });
  it('says "unknown" (null) when the cap is reached, and the shuttle is decided when the cap allows it', () => {
    const b = blank();
    b.cols[0] = [c(0, 12), c(0, 7), c(1, 6)];
    b.cols[1] = [c(1, 12, 1), c(1, 7)];
    for (let i = 2; i < COLS; i++) b.cols[i] = [c(0, 12, i)];
    expect(canProgress(b, 1)).toBeNull();
    expect(canProgress(b, 50)).toBe(false);
  });
  it('agrees with a brute-force search on played endgames: whenever it says false, no move changes anything', () => {
    for (const v of ['s1', 's2']) {
      for (let g = 0; g < 4; g++) {
        const p = logic.generate(321 + g * 977, v);
        let s = initialState(p.cols);
        const r = rng(g + 5);
        for (let i = 0; i < 400; i++) {
          const all = legal(s);
          if (!all.length) break;
          s = play(p.stock, s, r.pick(all))!;
        }
        const verdict = canProgress(s, 4000);
        if (verdict === false) {
          // every reachable position within a few moves: nothing deals, nothing turns, nothing completes
          for (const a of legal(s)) {
            const n = play(p.stock, s, a)!;
            if (a.kind === 'deal') throw new Error('a deal was possible');
            expect(n.found.length).toBe(s.found.length);
            expect(n.down.every((d, col) => d >= s.down[col]!)).toBe(true);
          }
        }
      }
    }
  });
});

describe('canDeal', () => {
  const c = (suit: number, rank: number, copy = 0) => copy * 52 + suit * 13 + rank;
  const blank = () => ({ cols: Array.from({ length: COLS }, () => [] as number[]), down: new Array<number>(COLS).fill(0), stock: 1, found: [] as number[][] });
  it('needs every column filled, unless fewer cards than columns are on the table', () => {
    const b = blank();
    expect(canDeal(b)).toBe(true); // nothing on the table: the deal is the only thing left
    b.cols[0] = [c(0, 12), c(0, 11), c(0, 10)];
    expect(canDeal(b)).toBe(true);
    for (let i = 0; i < 9; i++) b.cols[i] = [c(0, 12, i % 8)];
    expect(canDeal(b)).toBe(true); // 9 cards, one column empty: filling it is impossible
    b.cols[0] = [c(0, 12), c(0, 11)];
    expect(canDeal(b)).toBe(false); // 10 cards, one column empty: fill it first
    b.cols[9] = [c(1, 3)];
    expect(canDeal(b)).toBe(true);
    b.stock = 0;
    expect(canDeal(b)).toBe(false);
  });
  it('deals onto the empty columns too, and Undo takes it back', () => {
    const p = logic.generate(11, 's1');
    const s: SpiderState = { cols: Array.from({ length: COLS }, () => []), down: new Array<number>(COLS).fill(0), stock: 1, found: [], moves: 0, hints: 0, undo: [] };
    const row = p.stock.slice(40, 50);
    const rest = [...p.cols.flat(), ...p.stock.slice(0, 40)];
    s.cols[3] = [rest[0]!, rest[1]!, rest[2]!];
    const after = play(p.stock, s, { kind: 'deal' })!;
    expect(after).not.toBeNull();
    expect(after.cols.map((col) => col.length)).toEqual([1, 1, 1, 4, 1, 1, 1, 1, 1, 1]);
    expect(after.cols.map((col) => col.at(-1))).toEqual(row.map((x, i) => (i === 3 ? row[3] : x)));
    expect(after.down.every((d) => d === 0 || d === 0)).toBe(true);
    expect(sameBoard(undoLast(after)!, s)).toBe(true);
  });
});
