import { describe, expect, it } from 'vitest';
import logic from './index';
import { K, initialKState, mv, play, wellFormed } from './rules';
import { restartState } from './restart';

describe('restartState', () => {
  const p = logic.generate(10160, 'draw1');

  it('puts the deal back as dealt but keeps the move and hint counts', () => {
    let s = initialKState(p);
    s = play(s, mv(K.DRAW), p.draw)!;
    s = play(s, mv(K.DRAW), p.draw)!;
    s = { ...s, hints: 3 };
    const r = restartState(p, s);
    expect(r.moves).toBe(2);
    expect(r.hints).toBe(3);
    const fresh = initialKState(p);
    expect(r.tab).toEqual(fresh.tab);
    expect(r.down).toEqual(fresh.down);
    expect(r.stock).toEqual(fresh.stock);
    expect(r.waste).toEqual([]);
    expect(r.found).toEqual([0, 0, 0, 0]);
    expect(r.undo).toEqual([]);
    expect(wellFormed(p, r)).toBe(true);
  });

  it('does not share arrays with the puzzle or the old state', () => {
    const s = initialKState(p);
    const r = restartState(p, s);
    expect(r.tab[0]).not.toBe(p.tab[0]);
    expect(r.stock).not.toBe(p.stock);
    expect(r.tab).not.toBe(s.tab);
  });
});
