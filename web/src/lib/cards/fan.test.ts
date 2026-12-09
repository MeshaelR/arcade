import { describe, expect, it } from 'vitest';
import { REF_DOWN as K_DOWN, REF_UP as K_UP, geometry as klondike, steps as klondikeSteps } from '../../games/klondike/layout';
import { REF_DOWN as S_DOWN, REF_UP as S_UP, geometry as spider, steps as spiderSteps } from '../../games/spider/layout';
import { OPEN_FRAC, fanSteps, indexBand, openFuStep } from './geometry';

const SIZES: [number, number][] = [
  [390, 690],
  [390, 844],
  [360, 560],
  [768, 1024],
  [1024, 768],
  [1280, 800],
  [1920, 1080],
];

describe('openFuStep: how far a fan opens, for both games', () => {
  it('is never below the default comfortable step, never above OPEN_FRAC of the card, and grows with the room', () => {
    const cw = 50;
    const ch = 70;
    const base = Math.round(indexBand(cw) * 1.3);
    expect(openFuStep({ cw, ch, span: 200, refDown: 6, refUp: 13 })).toBe(base); // no room to spare: the default
    let prev = 0;
    for (let span = 200; span <= 900; span += 50) {
      const v = openFuStep({ cw, ch, span, refDown: 6, refUp: 13 });
      expect(v).toBeGreaterThanOrEqual(base);
      expect(v).toBeLessThanOrEqual(Math.max(base, Math.round(ch * OPEN_FRAC)));
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
    expect(prev).toBe(Math.round(ch * OPEN_FRAC));
  });

  it('is what both games open their fan to, and both squeeze from it with the engine fanSteps', () => {
    for (const [w, h] of SIZES) {
      const k = klondike(w, h);
      const kSpan = k.bottom - k.tabY;
      expect(k.fuOpen, `klondike ${w}x${h}`).toBe(openFuStep({ cw: k.cw, ch: k.ch, span: kSpan, refDown: K_DOWN, refUp: K_UP }));
      const s = spider(w, h);
      const sSpan = s.bottom - s.tabY;
      expect(s.fuOpen, `spider ${w}x${h}`).toBe(openFuStep({ cw: s.cw, ch: s.ch, span: sSpan, refDown: S_DOWN, refUp: S_UP }));
      // a column that fits has exactly the engine's steps for the game's fuComfort
      for (const [nd, nu] of [[0, 1], [2, 4], [3, 8], [5, 12]] as const) {
        expect(klondikeSteps(k, nd, nu), `klondike ${w}x${h} ${nd}+${nu}`).toEqual(fanSteps({ ch: k.ch, cw: k.cw, nDown: nd, nUp: nu, span: kSpan, fuComfort: k.fuOpen }));
        expect(spiderSteps(s, nd, nu), `spider ${w}x${h} ${nd}+${nu}`).toEqual(fanSteps({ ch: s.ch, cw: s.cw, nDown: nd, nUp: nu, span: sSpan, fuComfort: s.fuOpen }));
      }
    }
  });

  it("on an upright phone neither game opens its fan past the engine's share of a card", () => {
    // neither game has a fan of its own: both are bounded by the engine's OPEN_FRAC
    const k = klondike(390, 844);
    const s = spider(390, 844);
    expect(k.fuOpen / k.ch).toBeLessThanOrEqual(OPEN_FRAC + 0.01);
    expect(s.fuOpen / s.ch).toBeLessThanOrEqual(OPEN_FRAC + 0.01);
  });
});
