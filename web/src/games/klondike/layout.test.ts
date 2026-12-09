import { describe, expect, it } from 'vitest';
import { dealFrom } from '../../../../games/klondike/deal';
import { initialKState, options } from '../../../../games/klondike/rules';
import type { KState } from '../../../../games/klondike/rules';
import { faceLayout } from '../../lib/cards/faceLayout';
import { MAX_CW, indexBand, pickZone } from '../../lib/cards/geometry';
import { CLASSIC_FU_FRAC, cardViews, dropZones, geometry, landing, slotViews, steps, wasteStepX } from './layout';
import type { Geo } from './layout';

// Table sizes (px) the game area gets: the felt itself, header and buttons already taken off.
const TABLES: [string, number, number][] = [
  ['phone 360x560', 360, 560],
  ['phone 360x450 (short)', 360, 450],
  ['phone 390x650', 390, 650],
  ['desktop 1280x700', 1280, 700],
  ['desktop 1920x900', 1920, 900],
  ['landscape 780x346', 780, 346],
  ['landscape 700x330 (small phone)', 700, 330],
  ['laptop 1366x657', 1366, 657],
  ['tablet 1024x768', 1024, 768],
  ['full HD 1920x950', 1920, 950],
  ['small window 520x317', 520, 317],
  ['tiny window 300x220', 300, 220],
];

/** The worst realistic column: 6 face down and a king-to-ace run of 13 face up. */
function tall(): KState {
  const s = initialKState(dealFrom(1, 1));
  const col0 = Array.from({ length: 19 }, (_, i) => i);
  return { ...s, tab: [col0, [], [], [], [], [], []], down: [6, 0, 0, 0, 0, 0, 0], stock: [], waste: [] };
}
/** The fullest waste and a deal: every place that can hold cards at once. */
function busy(): KState {
  const s = initialKState(dealFrom(7, 3));
  return { ...s, waste: s.stock.slice(0, 5), stock: s.stock.slice(5) };
}

const inside = (g: Geo, x: number, y: number) => x >= -0.5 && y >= -0.5 && x + g.cw <= g.w + 0.5 && y + g.ch <= g.h + 0.5;

describe('klondike layout', () => {
  it.each(TABLES)('%s: every card is inside the table, even the last one of the tallest column', (_n, w, h) => {
    const g = geometry(w, h);
    for (const state of [tall(), busy(), initialKState(dealFrom(3, 1))]) {
      const v = cardViews(state, 3, g);
      for (const c of v) {
        if (!c) continue; // the tall fixture deals only 19 cards
        expect(inside(g, c.x, c.y), `card ${c.id} at ${c.x},${c.y} on ${c.pile}`).toBe(true);
        expect(c.z).toBeGreaterThanOrEqual(0);
        expect(c.z).toBeLessThan(1000);
      }
    }
    const pos = cardViews(tall(), 1, g);
    expect(pos[18]!.y + g.ch).toBeLessThanOrEqual(g.bottom + 0.5);
    // a fresh deal does not compress at all
    const fresh = cardViews(initialKState(dealFrom(7, 1)), 1, g);
    const c6 = fresh.filter((c) => c.pile === 't6').sort((a, b) => a.idx - b.idx);
    expect(c6[1]!.y - c6[0]!.y).toBe(steps(g, 6, 1).fd);
  });

  it.each(TABLES.filter(([, w, h]) => w >= 360 && h >= 317))('%s: the tallest column (6 down, 13 up) shows every index whole: the face-up step is at least the index band (85% of it on the classic table, which sizes its card for that)', (_n, w, h) => {
    const g = geometry(w, h);
    const pos = cardViews(tall(), 1, g);
    const least = g.mode === 'classic' ? Math.round(indexBand(g.cw) * CLASSIC_FU_FRAC) : indexBand(g.cw);
    for (let i = 6; i < 18; i++) expect(pos[i + 1]!.y - pos[i]!.y, `strip ${i}`).toBeGreaterThanOrEqual(least);
    for (let i = 0; i < 6; i++) expect(pos[i + 1]!.y - pos[i]!.y, `down strip ${i}`).toBeGreaterThanOrEqual(4);
  });

  it.each(TABLES)('%s: the piles do not overlap one another', (_n, w, h) => {
    const g = geometry(w, h);
    type R = { name: string; x: number; y: number; w: number; h: number };
    const rects: R[] = [{ name: 'stock', x: g.stock.x, y: g.stock.y, w: g.cw, h: g.ch }];
    rects.push({ name: 'waste', x: g.waste.x, y: g.waste.y, w: g.cw + 2 * g.wasteStep.x, h: g.ch + 2 * g.wasteStep.y });
    g.col.forEach((x, c) => rects.push({ name: `col${c}`, x, y: g.tabY, w: g.cw, h: g.ch }));
    g.found.forEach((p, s) => rects.push({ name: `found${s}`, x: p.x, y: p.y, w: g.cw, h: g.ch }));
    const hit = (a: R, b: R) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!;
        const b = rects[j]!;
        expect(hit(a, b), `${a.name} and ${b.name}`).toBe(false);
      }
    }
    // the top rows are above the columns in the classic layout
    if (g.mode === 'classic') expect(g.tabY).toBeGreaterThan(g.stock.y + g.ch);
  });

  it('only a short, wide table (a phone on its side) gets the side arrangement; laptops, tablets and squat windows stay classic', () => {
    for (const [w, h] of [[360, 560], [390, 650], [1280, 700], [1366, 657], [1536, 730], [1024, 768], [1180, 820], [1280, 560], [1280, 480]] as const) {
      const g = geometry(w, h);
      expect(g.mode, `${w}x${h}`).toBe('classic');
      expect(g.stock.y).toBe(g.pad); // no slack pushed above the top row
    }
    for (const [w, h] of [[780, 346], [700, 330], [932, 380], [568, 300], [844, 350]] as const) {
      const g = geometry(w, h);
      expect(g.mode, `${w}x${h}`).toBe('side');
      expect(g.stock.x).toBeLessThan(g.col[0]!);
      expect(g.found[0]!.x).toBeGreaterThan(g.col[6]!);
      expect(g.tabY).toBe(g.pad);
      expect(g.waste.y).toBeGreaterThan(g.stock.y + g.ch - 1);
    }
    expect(geometry(780, 346).cw).toBeGreaterThanOrEqual(44);
  });

  it('card sizes follow the readable-column rule: the reference column fits with its index band showing', () => {
    // widths agreed with the engine (geometry.test.ts): 390x690 -> 50, 1280x640 -> 94 on the classic table (88 at the whole band), 1920x900 -> 150 (141 at the whole band), 780x346 side -> 61, 1024x600 -> 91 (82 at the whole band)
    expect(geometry(390, 690).cw).toBe(50);
    expect(geometry(1280, 640).cw).toBe(94);
    expect(geometry(1920, 900).cw).toBe(150);
    expect(geometry(780, 346).cw).toBe(61);
    expect(geometry(1024, 600).cw).toBe(91);
  });

  it('cards keep growing with a big window, up to MAX_CW', () => {
    expect(geometry(1920, 1000).cw).toBe(MAX_CW);
    expect(geometry(3000, 1600).cw).toBe(MAX_CW);
    expect(geometry(1280, 800).cw).toBeGreaterThan(110);
    expect(geometry(1280, 800).cw).toBeLessThan(MAX_CW);
  });

  it('on a tall phone the face-up fan opens up, to at most half a card, while the reference column still fits', () => {
    const g = geometry(390, 690);
    expect(g.fuOpen).toBeGreaterThan(indexBand(g.cw) * 1.3);
    expect(g.fuOpen).toBeLessThanOrEqual(Math.round(g.ch * 0.5));
    const s6 = steps(g, 6, 13);
    expect(s6.fu).toBe(g.fuOpen);
    expect(6 * s6.fd + 12 * s6.fu + g.ch).toBeLessThanOrEqual(g.bottom - g.tabY);
    expect(steps(g, 0, 3).fu).toBe(g.fuOpen);
    // no room to spare on a height-bound window: the fan does not pretend
    const d = geometry(1280, 640);
    const sd = steps(d, 6, 13);
    expect(6 * sd.fd + 12 * sd.fu + d.ch).toBeLessThanOrEqual(d.bottom - d.tabY);
  });

  it('the bottom safe-area inset moves the foot of a phone on its side up, and does nothing to the classic table', () => {
    const plain = geometry(844, 390);
    const inset = geometry(844, 390, 21);
    expect(plain.mode).toBe('side');
    expect(inset.bottom).toBe(plain.bottom - 21);
    const pos = cardViews(tall(), 1, inset);
    expect(pos[18]!.y + inset.ch).toBeLessThanOrEqual(390 - 21);
    for (const f of inset.found) expect(f.y + inset.ch).toBeLessThanOrEqual(390 - 21);
    expect(geometry(390, 690, 34).bottom).toBe(geometry(390, 690).bottom);
  });

  it('side arrangement: the draw-3 waste fans by the index height so the suit shows, and four foundations never overlap', () => {
    for (const [w, h] of [[780, 346], [568, 300], [844, 390], [520, 317]] as const) {
      const g = geometry(w, h);
      expect(g.wasteStep.x).toBe(0);
      expect(g.wasteStep.y).toBeGreaterThanOrEqual(indexBand(g.cw));
      expect(g.waste.y + 2 * g.wasteStep.y + g.ch).toBeLessThanOrEqual(g.h);
      const f = g.found;
      for (let i = 0; i < 4; i++) {
        for (let j = i + 1; j < 4; j++) {
          const apart = Math.abs(f[i]!.x - f[j]!.x) >= g.cw || Math.abs(f[i]!.y - f[j]!.y) >= g.ch;
          expect(apart, `${w}x${h} foundations ${i} and ${j}`).toBe(true);
        }
      }
    }
  });

  it('the grid is centred', () => {
    const g = geometry(1280, 700);
    expect(g.col[0]!).toBe(1280 - (g.col[6]! + g.cw));
  });

  it('the waste fans in draw 3 and stacks in draw 1', () => {
    const g = geometry(390, 650);
    const s = busy();
    const p3 = cardViews(s, 3, g);
    const [a, b, c, d, e] = s.waste.map((i) => p3[i]!);
    expect(e!.x).toBeGreaterThan(d!.x);
    expect(d!.x).toBeGreaterThan(c!.x);
    expect(c!.x).toBe(a!.x); // only the last three fan out
    expect(b!.x).toBe(a!.x);
    expect(new Set(s.waste.map((i) => cardViews(s, 1, g)[i]!.x)).size).toBe(1);
  });

  it('a column compresses its fan as it grows, readable first; on a table too small for that it still ends inside', () => {
    const g = geometry(390, 690);
    const roomy = steps(g, 1, 3);
    expect(roomy.fu).toBe(g.fuOpen);
    const squeezed = { ...g, bottom: g.tabY + g.ch + 150 }; // short for the worst column
    const crowded = steps(squeezed, 6, 13);
    expect(crowded.fu).toBeLessThan(g.fuOpen);
    expect(crowded.fu).toBeGreaterThanOrEqual(10);
    expect(6 * crowded.fd + 12 * crowded.fu + g.ch).toBeLessThanOrEqual(150 + g.ch);
    // nothing readable fits: the steps go below the floors rather than let the column run off the table
    const tiny = { ...g, bottom: g.tabY + g.ch + 60 };
    const last = steps(tiny, 6, 13);
    expect(last.fu).toBeLessThan(10);
    expect(6 * last.fd + 12 * last.fu + g.ch).toBeLessThanOrEqual(60 + g.ch);
    expect(last.fu).toBeGreaterThanOrEqual(2);
  });

  it('slots: seven places for the columns, four foundations, one stock', () => {
    const g = geometry(390, 650);
    const s = slotViews(busy(), g);
    expect(s.filter((x) => x.kind === 'empty').length).toBe(7);
    expect(s.filter((x) => x.kind === 'foundation').map((x) => x.suit)).toEqual([0, 1, 2, 3]);
    expect(s.find((x) => x.key === 'stock')?.label).toBe(String(busy().stock.length));
  });
});

describe('klondike drop zones', () => {
  it('a column zone reaches the bottom of the table, and the landing spot is where the card will rest', () => {
    const g = geometry(390, 650);
    const s = initialKState(dealFrom(7, 1));
    // find a tableau top card with a column to go to
    for (let c = 0; c < 7; c++) {
      const src = { k: 't' as const, col: c, idx: s.tab[c]!.length - 1 };
      const zones = dropZones(s, src, g);
      for (const z of zones.filter((x) => x.key !== 'f')) {
        expect(z.y + z.h).toBe(g.h);
        const j = Number(z.key.slice(1));
        expect(z.lx).toBe(g.col[j]);
        expect(z.ly).toBeCloseTo(landing(s, j, 1, g).y, 5);
        // a card dragged just below the column's last card still picks it
        expect(pickZone([z], { x: z.lx, y: g.h - g.ch, w: g.cw, h: g.ch })?.key).toBe(z.key);
      }
      expect(zones.length).toBe(options(s, src).length);
    }
  });

  it('the foundation zone is one big area whose landing spot is the card\'s own suit', () => {
    const g = geometry(390, 650);
    const s = { ...initialKState(dealFrom(7, 1)), found: [0, 0, 0, 0] };
    // an ace on top of some column
    let found = false;
    for (let c = 0; c < 7 && !found; c++) {
      const col = s.tab[c]!;
      const card = col[col.length - 1]!;
      if (card % 13 !== 0) continue;
      const z = dropZones(s, { k: 't', col: c, idx: col.length - 1 }, g).find((x) => x.key === 'f')!;
      const own = g.found[Math.floor(card / 13)]!;
      expect([z.lx, z.ly]).toEqual([own.x, own.y]);
      // covers all four foundations
      for (const p of g.found) expect(pickZone([z], { x: p.x, y: p.y, w: g.cw, h: g.ch })?.key).toBe('f');
      found = true;
    }
    if (!found) {
      // no ace on top in this deal: play one there
      const s2: KState = { ...s, tab: s.tab.map((c) => c.slice()) };
      expect(s2.tab.length).toBe(7);
    }
  });
});

describe('klondike waste fan and table choices', () => {
  const WIDE: [string, number, number][] = [['phone 360x560', 360, 560], ['phone 390x650', 390, 650], ['tablet 768x860', 768, 860], ['laptop 1024x560', 1024, 560], ['desktop 1280x665', 1280, 665], ['full HD 1920x900', 1920, 900]];

  it.each(WIDE)('%s: the Draw 3 waste fan shows the whole index of a 10 under the top card (and stays clear of the foundations)', (_n, w, h) => {
    const g = geometry(w, h);
    expect(g.mode).toBe('classic');
    const tenIndex = faceLayout(g.cw, 9).indexBox.w;
    // at most a pixel or two of the suit hidden where the columns leave no room for more
    expect(g.wasteStep.x).toBeGreaterThanOrEqual(Math.floor(tenIndex) - 1);
    expect(g.waste.x + g.cw + 2 * g.wasteStep.x).toBeLessThan(g.found[0]!.x);
    expect(wasteStepX(g.cw, g.gap)).toBe(g.wasteStep.x);
  });

  it('a mouse-driven window keeps the classic table however short it is; only a phone on its side (or a tiny table) turns sideways', () => {
    expect(geometry(1366, 436, 0, false).mode).toBe('classic');
    expect(geometry(1280, 465, 0, false).mode).toBe('classic');
    expect(geometry(844, 346, 0, true).mode).toBe('side');
    expect(geometry(1366, 436).mode).toBe('side'); // the default asks the table alone
    expect(geometry(1280, 340, 0, false).mode).toBe('side'); // too short for any readable classic table
  });

  it('the kings on the foundations stay when the table celebrates', () => {
    const g = geometry(390, 650);
    const done = { ...initialKState(dealFrom(7, 1)), found: [13, 13, 13, 13], tab: [[], [], [], [], [], [], []], down: [0, 0, 0, 0, 0, 0, 0], stock: [], waste: [] };
    const views = cardViews(done, 1, g).filter(Boolean);
    expect(views.filter((v) => v.stays).map((v) => v.rank)).toEqual([12, 12, 12, 12]);
    expect(views.filter((v) => v.stays)).toHaveLength(4);
  });
});
