import { describe, expect, it } from 'vitest';
import { rng } from '../core/prng';
import { dealFor } from './deal';
import type { Suits } from './deal';
import { COLS, DEALS, UNDO_CAP, canDeal, canMove, cardCounts, initialState, isMovable, isWon, linked, play, rankTargets, targets, topRunLen, undoLast } from './rules';
import type { Action, Board, SpiderState } from './rules';
import { genCodes, unpack } from './solver';

const A = 0; // ranks: Ace = 0 .. King = 12; card = suit * 13 + rank
const c = (suit: number, rank: number) => suit * 13 + rank;
const blank = (): SpiderState => ({ cols: Array.from({ length: COLS }, () => []), down: new Array<number>(COLS).fill(0), stock: DEALS, found: [], moves: 0, hints: 0, undo: [] });
const board = (s: SpiderState): Board => ({ cols: s.cols, down: s.down, stock: s.stock, found: s.found });
/** A finished run of one suit as `found` keeps it: King first, Ace last. */
const KA = (suit: number) => Array.from({ length: 13 }, (_, i) => c(suit, 12 - i));
const STOCK = Array.from({ length: 50 }, (_, i) => c(i % 2, i % 13));

describe('runs', () => {
  it('links only same-suit descending neighbours', () => {
    expect(linked(c(0, 5), c(0, 4))).toBe(true);
    expect(linked(c(0, 5), c(1, 4))).toBe(false);
    expect(linked(c(0, 5), c(0, 6))).toBe(false);
    expect(linked(c(1, A), c(0, 12))).toBe(false); // the next suit's Ace is not "a King plus one"
  });
  it('moves a whole same-suit run, never a mixed or face-down one', () => {
    const s = blank();
    s.cols[0] = [c(0, 8), c(0, 7), c(0, 6), c(1, 5), c(1, 4)];
    s.down[0] = 1;
    expect(isMovable(s.cols[0]!, 1, 3)).toBe(true);
    expect(isMovable(s.cols[0]!, 1, 2)).toBe(false); // 6 of suit 0 then 5 of suit 1
    expect(isMovable(s.cols[0]!, 1, 0)).toBe(false); // face down
    expect(topRunLen(s.cols[0]!, 1)).toBe(2);
  });
  it('builds on any suit one rank higher, onto empty columns, and nowhere else', () => {
    const s = blank();
    s.cols[0] = [c(0, 6)];
    s.cols[1] = [c(1, 7)];
    s.cols[2] = [c(1, 9)];
    expect(canMove(board(s), 0, 0, 1)).toBe(true);
    expect(canMove(board(s), 0, 0, 2)).toBe(false);
    expect(canMove(board(s), 0, 0, 3)).toBe(true); // empty column
    expect(canMove(board(s), 0, 0, 0)).toBe(false);
    expect(targets(board(s), 0, 0)).toEqual([1]); // moving a lone column to an empty one is pointless
  });
  it('offers one empty column only, and ranks same-suit builds first, empty last', () => {
    const s = blank();
    s.cols[0] = [c(3, 11), c(0, 6), c(0, 5)];
    s.down[0] = 1;
    s.cols[1] = [c(1, 7)];
    s.cols[2] = [c(0, 8), c(0, 7)];
    const t = targets(board(s), 0, 1);
    expect(t).toEqual([1, 2, 3]);
    expect(rankTargets(board(s), 0, 1)).toEqual([2, 1, 3]);
  });
});

describe('completed runs', () => {
  it('removes a K-to-A run of one suit, flips what is under it, and undo puts it all back', () => {
    const s = blank();
    s.cols[0] = [c(1, 3), c(0, 12), ...Array.from({ length: 11 }, (_, i) => c(0, 11 - i))]; // face-down 4, then K..2
    s.down[0] = 1;
    s.cols[1] = [c(2, 5), c(0, A)];
    s.cols[2] = [c(1, 1), c(1, 2)];
    s.cols[3] = [c(1, 9), c(1, 2)];
    const before = JSON.stringify(s);
    const next = play(STOCK, s, { kind: 'move', from: 1, idx: 1, to: 0 })!;
    expect(next).not.toBeNull();
    expect(next.found).toEqual([KA(0)]);
    expect(next.cols[0]).toEqual([c(1, 3)]);
    expect(next.down[0]).toBe(0); // the card under the run turned face up
    expect(next.cols[1]).toEqual([c(2, 5)]);
    expect(next.down[1]).toBe(0);
    expect(JSON.stringify(s)).toBe(before); // play never mutates
    const back = undoLast(next)!;
    expect(back.cols).toEqual(s.cols);
    expect(back.down).toEqual(s.down);
    expect(back.found).toEqual([]);
    expect(back.moves).toBe(2); // undo counts as a move
  });
  it('does not remove a run with a face-down card in it, or a run of mixed suits', () => {
    const s = blank();
    s.cols[0] = [c(0, 12), ...Array.from({ length: 11 }, (_, i) => c(0, 11 - i))];
    s.down[0] = 5;
    s.cols[1] = [c(0, A)];
    // moving the Ace on completes a run only if all 13 are face up
    const n = play(STOCK, s, { kind: 'move', from: 1, idx: 0, to: 0 })!;
    expect(n.found).toEqual([]);
  });
  it('wins at eight runs', () => {
    expect(isWon({ cols: [], down: [], stock: 0, found: Array.from({ length: 8 }, () => KA(0)) })).toBe(true);
    expect(isWon({ cols: [], down: [], stock: 0, found: Array.from({ length: 7 }, () => KA(0)) })).toBe(false);
  });
});

describe('dealing', () => {
  it('puts one card on each column, and is refused while a column is empty or the stock is out', () => {
    const d = dealFor(7, 2);
    const s = initialState(d.cols);
    const n = play(d.stock, s, { kind: 'deal' })!;
    expect(n.stock).toBe(4);
    for (let i = 0; i < COLS; i++) expect(n.cols[i]!.length).toBe(s.cols[i]!.length + 1);
    expect(n.cols.map((col) => col[col.length - 1])).toEqual(d.stock.slice(0, 10));
    const e = { ...s, cols: s.cols.map((col, i) => (i === 3 ? [] : col)) };
    expect(canDeal(e)).toBe(false);
    expect(play(d.stock, e, { kind: 'deal' })).toBeNull();
    expect(play(d.stock, { ...s, stock: 0 }, { kind: 'deal' })).toBeNull();
  });
  it('a deal that completes a run removes it, and undo restores the exact board', () => {
    const s = blank();
    for (let i = 0; i < COLS; i++) s.cols[i] = [c(1, 12 - (i % 3))];
    // column 0: K..2 of suit 0 face up, the stock's next row ends its Ace there
    s.cols[0] = [c(2, 4), ...Array.from({ length: 12 }, (_, i) => c(0, 12 - i))];
    s.down[0] = 1;
    const stock = Array.from({ length: 50 }, () => c(1, 5));
    stock[0] = c(0, A);
    const n = play(stock, s, { kind: 'deal' })!;
    expect(n.found).toEqual([KA(0)]);
    expect(n.cols[0]).toEqual([c(2, 4)]);
    expect(n.down[0]).toBe(0);
    const back = undoLast(n)!;
    expect(back.cols).toEqual(s.cols);
    expect(back.down).toEqual(s.down);
    expect(back.stock).toBe(5);
    expect(back.found).toEqual([]);
  });
});

describe('undo', () => {
  const play100 = (suits: Suits, dealSeed: number, steps: number) => {
    const d = dealFor(dealSeed, suits);
    const r = rng(dealSeed * 31 + suits);
    let s = initialState(d.cols);
    const trail: SpiderState[] = [s];
    for (let i = 0; i < steps; i++) {
      const codes = genCodes(board(s));
      if (codes.length === 0) break;
      const a: Action = unpack(r.pick(codes));
      const n = play(d.stock, s, a);
      expect(n).not.toBeNull();
      s = n!;
      trail.push(s);
    }
    return { d, trail };
  };
  const same = (a: Board, b: Board) => {
    expect(a.cols).toEqual(b.cols);
    expect(a.down).toEqual(b.down);
    expect(a.stock).toBe(b.stock);
    expect(a.found).toEqual(b.found);
  };

  it.each([1, 2, 4] as Suits[])('every undo returns the previous board (%i suits), and the 104 cards are always accounted for', (suits) => {
    for (const dealSeed of [3, 11, 25]) {
      const { d, trail } = play100(suits, dealSeed, 260);
      const want = cardCounts(trail[0]!, d.stock);
      expect([...want.values()].every((n) => n === 1) && want.size === 104).toBe(true);
      for (const s of trail) expect(cardCounts(s, d.stock)).toEqual(want);
      let s = trail[trail.length - 1]!;
      for (let i = trail.length - 2; i >= 0 && s.undo.length > 0; i--) {
        s = undoLast(s)!;
        same(s, trail[i]!);
      }
    }
  });
  it('is capped, and an empty stack refuses', () => {
    const { trail } = play100(2, 5, 400);
    const last = trail[trail.length - 1]!;
    expect(last.undo.length).toBeLessThanOrEqual(UNDO_CAP);
    expect(undoLast(initialState(dealFor(1, 1).cols))).toBeNull();
    expect(JSON.stringify(last).length).toBeLessThan(20_000);
  });
});
