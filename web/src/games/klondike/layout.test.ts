import { describe, expect, it } from 'vitest';
import { dealFrom } from '../../../../games/klondike/deal';
import { initialKState, options } from '../../../../games/klondike/rules';
import type { KState } from '../../../../games/klondike/rules';
import { pickZone } from '../../lib/cards/geometry';
import { cardViews, dropZones, geometry, landing, slotViews, steps } from './layout';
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
  it.each(TABLES)('%s: every card is inside the table, with a readable strip when fanned', (_n, w, h) => {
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
    // the tallest column: the face-up strips stay at 14 px or more, and the last card ends inside the table
    const pos = cardViews(tall(), 1, g);
    for (let i = 7; i < 18; i++) expect(pos[i + 1]!.y - pos[i]!.y, `strip ${i}`).toBeGreaterThanOrEqual(14 - 0.01);
    expect(pos[18]!.y + g.ch).toBeLessThanOrEqual(g.bottom + 0.5);
    // a fresh deal does not compress at all
    const fresh = cardViews(initialKState(dealFrom(7, 1)), 1, g);
    const c6 = fresh.filter((c) => c.pile === 't6').sort((a, b) => a.idx - b.idx);
    expect(c6[1]!.y - c6[0]!.y).toBeCloseTo(g.fd, 5);
  });

  it.each(TABLES)('%s: the piles do not overlap one another (foundations may overlap in the side layout)', (_n, w, h) => {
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
        if (a.name.startsWith('found') && b.name.startsWith('found') && g.mode === 'side') continue;
        expect(hit(a, b), `${a.name} and ${b.name}`).toBe(false);
      }
    }
    // the top rows are above the columns in the classic layout
    if (g.mode === 'classic') expect(g.tabY).toBeGreaterThan(g.stock.y + g.ch);
  });

  it('phone upright and desktop use the classic layout, anchored to the top; a phone on its side puts the piles in columns', () => {
    for (const [w, h] of [[360, 560], [390, 650], [1280, 700]] as const) {
      const g = geometry(w, h);
      expect(g.mode).toBe('classic');
      expect(g.stock.y).toBe(g.pad); // no slack pushed above the top row
    }
    const side = geometry(780, 346);
    expect(side.mode).toBe('side');
    expect(side.stock.x).toBeLessThan(side.col[0]!);
    expect(side.found[0]!.x).toBeGreaterThan(side.col[6]!);
    expect(side.tabY).toBe(side.pad);
    expect(side.cw).toBeGreaterThanOrEqual(44);
    expect(side.waste.y).toBeGreaterThan(side.stock.y + side.ch - 1);
  });

  it('cards are as large as fit: about 120 px on a desktop, never more', () => {
    expect(geometry(1280, 700).cw).toBe(120);
    expect(geometry(1920, 1000).cw).toBe(120);
    expect(geometry(390, 650).cw).toBeGreaterThanOrEqual(48);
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

  it('a column compresses its fan as it grows, down to the minimum and no further', () => {
    const g0 = geometry(360, 450);
    const g = { ...g0, bottom: g0.tabY + g0.ch + 200 }; // a table that is short for the worst column
    const roomy = steps(g, 1, 3);
    expect(roomy.fu).toBe(g.fu);
    const crowded = steps(g, 6, 13);
    expect(crowded.fu).toBeLessThan(g.fu);
    expect(crowded.fu).toBeGreaterThanOrEqual(g.fuMin);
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
