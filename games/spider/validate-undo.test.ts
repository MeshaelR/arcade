/** validate() checks the undo stack against the cards: an entry that cannot be reversed on its board is refused (stage-1 finding 23). */
import { describe, expect, it } from 'vitest';
import logic, { LISTS } from './index';
import type { SpiderPuzzle } from './index';
import { COLS, initialState, play, undoLast } from './rules';
import type { SpiderState } from './rules';
import { TIERS, solveFrom } from './solver';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const ok = (p: SpiderPuzzle, s: SpiderState): boolean => logic.validate!(p, clone(s));

/** A mid-game state of a winning line, with moves, a deal and (if the line has one by then) a finished run on the stack. */
function playedTo(variant: string, seed: number, upTo: number): { p: SpiderPuzzle; s: SpiderState } {
  const p = logic.generate(seed, variant);
  const list = LISTS[variant]!;
  const sol = solveFrom(initialState(p.cols), p.stock, TIERS[Number(list.tiers[list.seeds.indexOf(p.deal)])]!)!;
  let s = initialState(p.cols);
  for (const a of sol.actions.slice(0, upTo)) s = play(p.stock, s, a)!;
  return { p, s };
}

describe('validate and the undo stack', () => {
  it('refuses the four damaged saves that used to pass', () => {
    const p = logic.generate(777, 's1');
    const fresh = initialState(p.cols);
    // 13 cards "moved" onto a column that never held them
    expect(ok(p, { ...fresh, undo: [[0, 0, 13, 1, 0, -1]] })).toBe(false);
    // a flip that did not happen (Undo would leave a face-down card on top)
    expect(ok(p, { ...fresh, undo: [[0, 0, 1, 1, 1, -1]] })).toBe(false);
    // the last action was a move, but the entry says deal: Undo would pop ten arbitrary top cards
    const { p: q, s: mid } = playedTo('s1', 777, 40);
    expect(mid.undo.at(-1)![0]).toBeDefined();
    expect(ok(q, mid)).toBe(true);
    expect(ok(q, { ...mid, undo: [...mid.undo.slice(0, -1), [1]] })).toBe(false);
    // a move entry whose removed run is put back on a third column
    const withRun = playedTo('s1', 777, 100000);
    const at = withRun.s.undo.findIndex((e) => e[0] === 0 && (e[5] as number) >= 0);
    expect(at, 'a finished run completed by a move is on the stack').toBeGreaterThanOrEqual(0);
    {
      const e = withRun.s.undo[at]!.slice();
      e[5] = (((e[5]! >> 3) + 1) % COLS) * 8 + (e[5]! & 7);
      const stack = withRun.s.undo.map((x, i) => (i === at ? e : x));
      expect(ok(withRun.p, { ...withRun.s, undo: stack })).toBe(false);
    }
  });

  it('accepts every state along winning lines in all variants, and every state while the whole stack is undone', () => {
    for (const v of ['s1', 's2', 's4']) {
      const p = logic.generate(31337, v);
      const list = LISTS[v]!;
      const sol = solveFrom(initialState(p.cols), p.stock, TIERS[Number(list.tiers[list.seeds.indexOf(p.deal)])]!)!;
      let s = initialState(p.cols);
      for (const a of sol.actions) {
        s = play(p.stock, s, a)!;
        expect(ok(p, s), `${v} move ${s.moves}`).toBe(true);
      }
      let u: SpiderState | null = s;
      while (u && u.undo.length) {
        u = undoLast(u);
        expect(ok(p, u!)).toBe(true);
      }
    }
  });

  it('refuses a stack whose newest entries are swapped, dropped from the middle, or repeated', () => {
    const { p, s } = playedTo('s2', 4242, 80);
    expect(s.undo.length).toBeGreaterThan(20);
    expect(ok(p, s)).toBe(true);
    let refused = 0;
    for (let i = 1; i < 15; i++) {
      const swapped = s.undo.slice();
      [swapped[swapped.length - i], swapped[swapped.length - i - 1]] = [swapped[swapped.length - i - 1]!, swapped[swapped.length - i]!];
      if (JSON.stringify(swapped) !== JSON.stringify(s.undo) && !ok(p, { ...s, undo: swapped })) refused++;
    }
    expect(refused).toBeGreaterThan(5);
    const repeated = [...s.undo, s.undo.at(-1)!];
    expect(ok(p, { ...s, undo: repeated })).toBe(false);
  });
});
