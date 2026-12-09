/**
 * genVersion 1 to 2: a save written by the old value-only rules becomes a state the new rules accept and can carry on from.
 * The old rules are kept in v1rules.testkit.ts and play the winning lines here; every few steps the old state is migrated
 * and checked: same board by value, validate() accepts it, and the rest of the line (with an Undo after each step) and a
 * full Undo of the migrated stack work.
 */
import { describe, expect, it } from 'vitest';
import { rng } from '../core/prng';
import { deck } from './deal';
import type { Suits } from './deal';
import logic, { LISTS } from './index';
import type { SpiderPuzzle } from './index';
import { COLS, DEALS, initialState, isWon, play, undoLast, valueBoard } from './rules';
import type { Action, SpiderState } from './rules';
import { TIERS, solveFrom } from './solver';
import * as v1 from './v1rules.testkit';

const migrate = (p: SpiderPuzzle, o: v1.SpiderState): SpiderState | null => logic.migrate!(p, JSON.parse(JSON.stringify(o)), 1);
const valid = (p: SpiderPuzzle, s: SpiderState): boolean => logic.validate!(p, JSON.parse(JSON.stringify(s)));

/** The deal as the OLD game dealt it: values only. */
function v1Deal(deal: number, suits: Suits) {
  const cards = rng(deal).shuffle(deck(suits).map((x) => x % 52));
  const cols: number[][] = [];
  let at = 0;
  for (let c = 0; c < COLS; c++) {
    const n = c < 4 ? 6 : 5;
    cols.push(cards.slice(at, at + n));
    at += n;
  }
  return { cols, stock: cards.slice(at, at + DEALS * COLS) };
}

describe('migrate (genVersion 1 to 2)', () => {
  it('turns states of the old rules, mid-game and won, into valid states that carry on to a win and undo cleanly', () => {
    let migrated = 0;
    for (const v of ['s1', 's2', 's4']) {
      const suits = ({ s1: 1, s2: 2, s4: 4 } as Record<string, Suits>)[v]!;
      for (let g = 0; g < 6; g++) {
        const seed = 31 + g * 104729;
        const p = logic.generate(seed, v);
        const list = LISTS[v]!;
        const sol = solveFrom(initialState(p.cols), p.stock, TIERS[Number(list.tiers[list.seeds.indexOf(p.deal)])]!)!;
        const od = v1Deal(p.deal, suits);
        // deals are the same deal by value, which is what makes migration possible at all
        expect(p.cols.map((c) => c.map((x) => x % 52))).toEqual(od.cols);
        let o = v1.initialState(od.cols);
        for (let i = 0; i < sol.actions.length; i++) {
          o = v1.play(od.stock, o, sol.actions[i] as v1.Action)!;
          if (i % 11 !== 0 && i !== sol.actions.length - 1) continue;
          migrated++;
          const m = migrate(p, o);
          expect(m, `${v} ${seed} step ${i}`).not.toBeNull();
          expect(valid(p, m!)).toBe(true);
          expect(m!.undo).toEqual([]);
          expect([m!.moves, m!.hints, m!.stock]).toEqual([o.moves, o.hints, o.stock]);
          expect(valueBoard(m!).cols).toEqual(o.cols);
          expect(m!.down).toEqual(o.down);
          expect(m!.found.map((r) => Math.floor((r[0]! % 52) / 13))).toEqual(o.found);
          // the rest of the winning line works, and every step can be undone
          let s = m!;
          for (const a of sol.actions.slice(i + 1)) {
            s = play(p.stock, s, a)!;
            expect(s).not.toBeNull();
            expect(valid(p, s)).toBe(true);
            expect(valid(p, undoLast(s)!)).toBe(true);
          }
          expect(isWon(s)).toBe(true);
          // undoing every step of what is played on the migrated state matches the old rules undoing theirs
          let u = m!;
          let ou = o;
          for (const a of sol.actions.slice(i + 1, i + 6)) {
            u = play(p.stock, u, a)!;
            ou = v1.play(od.stock, ou, a as v1.Action)!;
          }
          while (u.undo.length) {
            u = undoLast(u)!;
            ou = v1.undoLast(ou)!;
            expect(valueBoard(u).cols).toEqual(ou.cols);
            expect(valid(p, u)).toBe(true);
          }
        }
      }
    }
    expect(migrated).toBeGreaterThan(100);
  });

  it('keeps the undealt stock row and the face-down cards as the puzzle has them', () => {
    const p = logic.generate(1234, 's2');
    const od = v1Deal(p.deal, 2);
    let o = v1.initialState(od.cols);
    const a: Action = { kind: 'deal' };
    o = v1.play(od.stock, o, a as v1.Action)!;
    const m = migrate(p, o)!;
    expect(m.stock).toBe(4);
    for (let c = 0; c < COLS; c++) for (let i = 0; i < m.down[c]!; i++) expect(m.cols[c]![i]).toBe(p.cols[c]![i]);
    // the next row is still the row the puzzle will deal, so a deal after migrating deals the right cards
    const next = play(p.stock, m, a)!;
    expect(next.cols.map((c) => c.at(-1))).toEqual(p.stock.slice(10, 20));
  });

  it('does not carry the old undo stack over (undoing a deal would duplicate cards)', () => {
    const p = logic.generate(99, 's1');
    const od = v1Deal(p.deal, 1);
    const o = v1.play(od.stock, v1.initialState(od.cols), { kind: 'deal' } as v1.Action)!;
    expect(o.undo.length).toBe(1);
    expect(migrate(p, o)!.undo).toEqual([]);
  });

  it('returns null for anything that does not fit the deal or would not validate, and for other versions', () => {
    const p = logic.generate(5, 's1');
    const od = v1Deal(p.deal, 1);
    const o = v1.initialState(od.cols);
    expect(migrate(p, o)).not.toBeNull();
    expect(logic.migrate!(p, JSON.parse(JSON.stringify(o)), 2)).toBeNull();
    expect(logic.migrate!(p, null, 1)).toBeNull();
    expect(logic.migrate!(p, 'x', 1)).toBeNull();
    expect(logic.migrate!(p, {}, 1)).toBeNull();
    // a card missing, a card twice, a face-down card that is not the deal's, a suit that was never found
    const missing = JSON.parse(JSON.stringify(o)) as v1.SpiderState;
    missing.cols[0]!.pop();
    expect(migrate(p, missing)).toBeNull();
    const twice = JSON.parse(JSON.stringify(o)) as v1.SpiderState;
    twice.cols[0]![5] = twice.cols[1]![4]!;
    expect(migrate(p, twice)).toBeNull();
    const down = JSON.parse(JSON.stringify(o)) as v1.SpiderState;
    down.cols[0]![0] = (down.cols[0]![0]! + 1) % 52;
    expect(migrate(p, down)).toBeNull();
    const found = JSON.parse(JSON.stringify(o)) as v1.SpiderState;
    found.found = [0];
    expect(migrate(p, found)).toBeNull(); // a finished suit whose cards are still on the table
    const silly = JSON.parse(JSON.stringify(o)) as v1.SpiderState;
    silly.stock = 9;
    expect(migrate(p, silly)).toBeNull();
    const nan = JSON.parse(JSON.stringify(o)) as v1.SpiderState;
    nan.cols[2]![1] = 0.5;
    expect(migrate(p, nan)).toBeNull();
  });
});
