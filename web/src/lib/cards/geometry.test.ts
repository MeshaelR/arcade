import { describe, expect, it } from 'vitest';
import { CELEBRATE_MS, FALL_MS, LAUNCH_MS, fallFrames, unit } from './celebrate';
import {
  FU_FLOOR,
  MAX_CW,
  TAP_MS,
  TAP_SLOP,
  cardHeight,
  cardName,
  dragThreshold,
  fanSteps,
  faceSize,
  fitCard,
  indexBand,
  insideWithSlop,
  isTapGesture,
  overlapArea,
  pickZone,
  referenceHeight,
} from './geometry';
import { PIPS } from './pips';
import type { DropZone } from './types';

const zone = (key: string, x: number, y: number, w = 60, h = 400, lx = x, ly = y): DropZone => ({ key, x, y, w, h, lx, ly });
const card = (x: number, y: number) => ({ x, y, w: 60, h: 84 });

describe('pickZone', () => {
  const cols = [zone('a', 0, 100), zone('b', 70, 100), zone('c', 140, 100)];

  it('picks the zone the card overlaps most, not the one under the pointer', () => {
    // the card straddles a and b, mostly over b
    expect(pickZone(cols, card(40, 120))?.key).toBe('b');
    expect(pickZone(cols, card(20, 120))?.key).toBe('a');
  });

  it('needs a minimum overlap: a card dropped in the middle of nowhere goes home', () => {
    expect(pickZone(cols, card(300, 120))).toBeNull();
    expect(pickZone(cols, card(0, 0))).toBeNull(); // above every strip
    // a sliver is not enough, a good third is
    expect(pickZone([zone('a', 0, 100)], card(57, 120))).toBeNull();
    expect(pickZone([zone('a', 0, 100)], card(40, 120))?.key).toBe('a');
  });

  it('reaches a column strip anywhere down its length', () => {
    expect(pickZone(cols, card(70, 380))?.key).toBe('b');
  });

  it('breaks an exact tie towards the nearer landing spot', () => {
    const z = [zone('far', 0, 100, 60, 400, 0, 400), zone('near', 60, 100, 60, 400, 60, 100)];
    expect(pickZone(z, card(30, 120))?.key).toBe('near');
  });

  it('works with a big foundation zone and a tall column zone at once', () => {
    const found = zone('f', 300, 0, 280, 120, 400, 6);
    const col = zone('t0', 0, 130, 70, 300, 0, 200);
    expect(pickZone([found, col], card(380, 10))?.key).toBe('f');
    expect(pickZone([found, col], card(5, 200))?.key).toBe('t0');
  });

  it("lets the card's own place compete: a slide of a few px goes home, not to the neighbour", () => {
    const z = [zone('b', 70, 100, 60, 400)];
    const home = { x: 0, y: 120, w: 60, h: 84 };
    expect(pickZone(z, card(9, 120), 0.3, home)).toBeNull(); // 9 px sideways: nowhere near b
    expect(pickZone(z, card(40, 120), 0.3, home)?.key).toBe('b'); // 30 px over b, 20 over home: a deliberate drop
    // 33 px: 23 px over b (38%, enough on its own), 27 px over home: home wins and the card goes back
    expect(pickZone(z, card(33, 120))?.key).toBe('b');
    expect(pickZone(z, card(33, 120), 0.3, home)).toBeNull();
  });

  it('needs about 30% of the card over a zone by default', () => {
    const z = [zone('b', 100, 100, 60, 400)];
    expect(pickZone(z, card(60, 120))?.key).toBe('b'); // 20 of 60 px: 33%
    expect(pickZone(z, card(50, 120))).toBeNull(); // 10 px: 17%
    expect(pickZone(z, card(60, 120), 0.5)).toBeNull();
  });

  it('overlapArea is zero for rectangles that only touch', () => {
    expect(overlapArea({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 })).toBe(0);
    expect(overlapArea({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 })).toBe(25);
  });
});

describe('tap or drag', () => {
  it('a mouse lifts a card sooner than a finger', () => {
    expect(dragThreshold('mouse')).toBe(4);
    expect(dragThreshold('touch')).toBe(10);
    expect(dragThreshold('pen')).toBe(10);
  });
  it('a short quick gesture is a tap, a long or slow one is not', () => {
    expect(isTapGesture(0, 40)).toBe(true);
    expect(isTapGesture(TAP_SLOP, TAP_MS - 1)).toBe(true);
    expect(isTapGesture(TAP_SLOP + 1, 100)).toBe(false); // wandered
    expect(isTapGesture(5, TAP_MS)).toBe(false); // held
    expect(isTapGesture(40, 100)).toBe(false); // a flick across the table
  });
  it('a release near the pressed target counts, a release far from it does not', () => {
    const r = { x: 100, y: 50, w: 50, h: 70 };
    expect(insideWithSlop(120, 80, r)).toBe(true);
    expect(insideWithSlop(100 - 8, 50, r)).toBe(true);
    expect(insideWithSlop(100 - 9, 50, r)).toBe(false);
    expect(insideWithSlop(150 + 7, 120 + 7, r)).toBe(true);
    expect(insideWithSlop(150 + 8, 100, r)).toBe(false);
  });
});

describe('small helpers', () => {
  it('the face is drawn full from 64 px', () => {
    expect([30, 43, 44, 63, 64, 120].map(faceSize)).toEqual(['small', 'small', 'small', 'small', 'full', 'full']);
  });
  it('names the cards the way they are said', () => {
    expect(cardName(11, 1)).toBe('Queen of hearts');
    expect(cardName(0, 0)).toBe('Ace of spades');
    expect(cardName(9, 3)).toBe('Ten of diamonds');
  });
  it('every rank has the pips it counts, in three columns, the lower half upside down', () => {
    PIPS.forEach((p, i) => expect(p.length, `rank ${i + 1}`).toBe(i + 1));
    for (const p of PIPS.flat()) {
      expect([0, 1, 2]).toContain(p.c);
      expect(p.t).toBeGreaterThanOrEqual(0);
      expect(p.t).toBeLessThanOrEqual(1);
      // a pip stands on its head exactly when it is in the lower half
      expect(!!p.f).toBe(p.t > 0.5);
    }
    // symmetric: every pip has a partner on the opposite row (the middle row excepted)
    for (const set of PIPS) {
      const key = (c: number, t: number) => `${c}:${t.toFixed(3)}`;
      const have = new Set(set.map((p) => key(p.c, p.t)));
      for (const p of set) if (p.c !== 1 || (p.t !== 0.5 && set.length !== 7 && set.length !== 3 && set.length !== 5)) {
        if (p.c === 1 && set.length === 8) continue;
        if (p.c === 1 && (p.t === 0.25 || p.t === 0.75)) continue;
        expect(have.has(key(p.c, 1 - p.t)), `pip ${key(p.c, p.t)} of ${set.length}`).toBe(true);
      }
    }
  });
});

describe('the index band', () => {
  it('is 30% of the width, between 15 and 34 px', () => {
    expect([20, 30, 50, 64, 100, 113, 150, 200].map(indexBand)).toEqual([15, 15, 15, 19, 30, 34, 34, 34]);
  });
  it('card height is 1.4 times the width', () => {
    expect(cardHeight(50)).toBe(70);
    expect(cardHeight(33)).toBe(46);
  });
});

describe('fanSteps', () => {
  const cw = 100;
  const ch = cardHeight(cw); // 140: band 30, face-up comfortable 39, face-down comfortable 14, minimum 7
  const base = { cw, ch, nDown: 6, nUp: 13, span: 1000 };

  it('has room: the comfortable steps', () => {
    expect(fanSteps(base)).toEqual({ fu: 39, fd: 14 });
    expect(fanSteps({ ...base, nDown: 0, nUp: 1, span: 140 })).toEqual({ fu: 39, fd: 14 });
  });

  it('fuComfort opens the fan when there is room, is ignored when smaller, and still squeezes to fit', () => {
    expect(fanSteps({ ...base, fuComfort: 60 }).fu).toBe(60);
    expect(fanSteps({ ...base, fuComfort: 10 }).fu).toBe(39);
    const tight = fanSteps({ ...base, fuComfort: 60, span: 140 + 6 * 14 + 12 * 45 });
    expect(tight.fu).toBeLessThan(60);
    expect(tight.fu).toBeGreaterThanOrEqual(39);
  });

  it('squeezes the face-down steps first', () => {
    // 6 down + 12 up steps: comfortable needs 6*14 + 12*39 = 552 + 140. One step short of it: only fd shrinks.
    const r = fanSteps({ ...base, span: 140 + 552 - 6 });
    expect(r.fu).toBe(39);
    expect(r.fd).toBe(13);
    // down to halfway to the minimum (round((14 + 7) / 2) = 11) before a face-up step moves
    const r2 = fanSteps({ ...base, span: 140 + 6 * 11 + 12 * 39 });
    expect(r2).toEqual({ fd: 11, fu: 39 });
  });

  it('then squeezes the face-up steps to the index band, then the face-down steps to their minimum, then the face-up floor', () => {
    const r = fanSteps({ ...base, span: 140 + 6 * 11 + 12 * 35 });
    expect(r).toEqual({ fd: 11, fu: 35 });
    const atBand = fanSteps({ ...base, span: 140 + 6 * 11 + 12 * 30 });
    expect(atBand).toEqual({ fd: 11, fu: 30 });
    const midDown = fanSteps({ ...base, span: 140 + 6 * 9 + 12 * 30 });
    expect(midDown).toEqual({ fd: 9, fu: 30 });
    const leastDown = fanSteps({ ...base, span: 140 + 6 * 7 + 12 * 30 });
    expect(leastDown).toEqual({ fd: 7, fu: 30 });
    const floor = fanSteps({ ...base, span: 140 + 6 * 7 + 12 * 20 });
    expect(floor).toEqual({ fd: 7, fu: 20 });
    expect(fanSteps({ ...base, span: 140 + 6 * 7 + 12 * FU_FLOOR })).toEqual({ fd: 7, fu: FU_FLOOR });
  });

  it('never exceeds the span while the floor allows it, and never goes below the floor', () => {
    for (const cwv of [30, 50, 80, 120, 150]) {
      const chv = cardHeight(cwv);
      for (const nUp of [1, 5, 13, 19]) {
        for (const nDown of [0, 3, 6]) {
          for (const span of [chv + 10, chv + 100, chv * 3, chv * 6]) {
            const { fd, fu } = fanSteps({ cw: cwv, ch: chv, nDown, nUp, span });
            expect(fu).toBeGreaterThanOrEqual(FU_FLOOR);
            expect(fd).toBeGreaterThanOrEqual(Math.max(4, Math.round(chv * 0.05)));
            const used = nDown * fd + (nUp - 1) * fu + chv;
            const least = nDown * Math.max(4, Math.round(chv * 0.05)) + (nUp - 1) * FU_FLOOR + chv;
            if (least <= span) expect(used, `cw ${cwv} ${nDown}d ${nUp}u span ${span}`).toBeLessThanOrEqual(span);
          }
        }
      }
    }
  });

  it('a column of face-down cards only has one step fewer than cards', () => {
    expect(fanSteps({ cw, ch, nDown: 4, nUp: 0, span: ch + 3 * 14 })).toEqual({ fd: 14, fu: 39 });
    expect(fanSteps({ cw, ch, nDown: 4, nUp: 0, span: ch + 3 * 9 })).toEqual({ fd: 9, fu: 39 });
  });
});

describe('fitCard: the card size that holds a reference column', () => {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  /** The Klondike table above the tableau (the classic arrangement): padding, the stock row, a gap. */
  const klondike = (w: number, h: number) => {
    const pad = clamp(Math.round(w * 0.012), 4, 12);
    const gap = clamp(Math.round(w * 0.012), 3, 14);
    return fitCard({
      maxCw: MAX_CW,
      widthCw: Math.floor((w - 2 * pad - 6 * gap) / 7),
      availH: h,
      refDown: 6,
      refUp: 13,
      extraH: (ch) => 2 * pad + ch + clamp(Math.round(ch * 0.08), 6, 14),
    });
  };
  /** The Spider table, stock and finished runs in one row above ten columns. */
  const spider = (w: number, h: number) => {
    const pad = clamp(Math.round(w * 0.012), 4, 12);
    const gap = clamp(Math.round(w * 0.012), 3, 14);
    return fitCard({
      maxCw: MAX_CW,
      widthCw: Math.floor((w - 2 * pad - 9 * gap) / 10),
      availH: h,
      refDown: 5,
      refUp: 16,
      extraH: (ch) => 2 * pad + ch + clamp(Math.round(ch * 0.08), 6, 14),
    });
  };
  /** A phone on its side: nothing above the tableau, the stock beside it (9 wide for Klondike, 11 for Spider). */
  const side = (w: number, h: number, cols: number, gaps: number, down: number, up: number) => {
    const pad = clamp(Math.round(Math.min(w, h) * 0.02), 4, 10);
    const gap = clamp(Math.round(w * 0.007), 3, 8);
    return fitCard({ maxCw: MAX_CW, widthCw: Math.floor((w - 2 * pad - gaps * gap) / cols), availH: h, refDown: down, refUp: up, extraH: 2 * pad });
  };

  it('Klondike (6 down + 13 up) and Spider (5 down + 16 up) on the five reference tables', () => {
    // [table, Klondike classic, Spider top row, Klondike side, Spider side]
    expect(klondike(390, 690)).toBe(50); // an iPhone, upright: the width allows 50, the height would allow more
    expect(spider(390, 690)).toBe(33);
    expect(klondike(1280, 640)).toBe(88); // a laptop window: the height rules
    expect(spider(1280, 640)).toBe(78);
    expect(klondike(1920, 900)).toBe(141);
    expect(spider(1920, 900)).toBe(111);
    expect(klondike(780, 346)).toBe(42); // a phone on its side, stacked the classic way: too small, so the games use their side arrangement
    expect(spider(780, 346)).toBe(27);
    expect(side(780, 346, 9, 10, 6, 13)).toBe(61);
    expect(side(780, 346, 11, 12, 5, 16)).toBe(51);
    expect(klondike(1024, 600)).toBe(82); // an iPad window
    expect(spider(1024, 600)).toBe(74);
  });

  it('the column it promises does fit, and one pixel more would not (unless a cap stopped it)', () => {
    for (const [w, h] of [[390, 690], [1280, 640], [1920, 900], [1024, 600], [600, 500]] as const) {
      const cw = fitCard({ maxCw: MAX_CW, widthCw: 400, availH: h, refDown: 6, refUp: 13, extraH: (ch) => 20 + ch });
      expect(20 + cardHeight(cw) + referenceHeight(cw, 6, 13), `${w}x${h}`).toBeLessThanOrEqual(h);
      if (cw < MAX_CW) expect(20 + cardHeight(cw + 1) + referenceHeight(cw + 1, 6, 13)).toBeGreaterThan(h);
    }
  });

  it('is capped by maxCw and widthCw, and never below the minimum', () => {
    expect(fitCard({ maxCw: 150, widthCw: 90, availH: 5000, refDown: 6, refUp: 13, extraH: 0 })).toBe(90);
    expect(fitCard({ maxCw: 80, widthCw: 200, availH: 5000, refDown: 6, refUp: 13, extraH: 0 })).toBe(80);
    expect(fitCard({ maxCw: 150, widthCw: 200, availH: 50, refDown: 6, refUp: 13, extraH: 0 })).toBe(24);
    expect(MAX_CW).toBe(150);
  });
});

describe('the win (fallFrames)', () => {
  const input = { x0: 300, y0: 20, cw: 80, ch: 112, W: 1000, H: 600, seed: 7 };

  it('is deterministic', () => {
    expect(fallFrames(input)).toEqual(fallFrames({ ...input }));
    expect(unit(5, 1)).toBe(unit(5, 1));
    expect(fallFrames(input)).not.toEqual(fallFrames({ ...input, seed: 8 }));
  });

  it('starts where the card is, never drops below the bottom edge and leaves the table sideways', () => {
    for (let seed = 0; seed < 104; seed++) {
      for (const x0 of [10, 300, 900]) {
        const f = fallFrames({ ...input, x0, seed });
        expect(f[0]).toMatchObject({ offset: 0, x: x0, y: 20 });
        expect(f.at(-1)!.offset).toBe(1);
        for (const k of f) expect(k.y).toBeLessThanOrEqual(input.H - input.ch + 1e-6);
        const last = f.at(-1)!;
        expect(last.x > input.W || last.x < -input.cw, `seed ${seed} x0 ${x0} ends at ${last.x}`).toBe(true);
        // it does bounce: it reaches the floor
        expect(Math.max(...f.map((k) => k.y))).toBeGreaterThan(input.H - input.ch - 25);
      }
    }
  });

  it('takes about 2.4 s whatever the number of cards: the last launch plus one fall', () => {
    expect(LAUNCH_MS + FALL_MS).toBe(CELEBRATE_MS);
    expect(CELEBRATE_MS).toBeGreaterThan(2200);
    expect(CELEBRATE_MS).toBeLessThan(2600);
  });
});
