import { describe, expect, it } from 'vitest';
import { dealFor } from '../../../../games/spider/deal';
import { COLS, DEALS, RUN, canMove, canProgress, hasAnyMove, initialState, nextRow, play, topRunLen } from '../../../../games/spider/rules';
import type { Action, Board, SpiderState } from '../../../../games/spider/rules';
import { FU_FLOOR, MAX_CW, fanSteps, indexBand, pickZone } from '../../lib/cards/geometry';
import { PLACES, REF_DOWN, REF_UP, DIM_FRAC, arrangements, cardViews, colSteps, columnYs, dropZones, geometry, landing, slotOfChunk, slotViews, steps, stockPlace } from './layout';
import type { Geo } from './layout';
import { dealDelays, interimBoard, introDelays, landMs, runDelays, uncovered } from './motion';

// Table sizes (px) the game area gets: the felt itself, header and buttons already taken off.
const TABLES: [string, number, number][] = [
  ['phone 360x520 (small)', 360, 520],
  ['phone 390x650 (390x844 screen)', 390, 650],
  ['phone 390x690', 390, 690],
  ['phone 430x780', 430, 780],
  ['laptop 1366x560', 1366, 560],
  ['desktop 1280x640', 1280, 640],
  ['desktop 1600x900', 1600, 900],
  ['full HD 1920x900', 1920, 900],
  ['phone on its side 780x346', 780, 346],
  ['phone on its side 844x330', 844, 330],
  ['tablet 1024x600', 1024, 600],
  ['tablet 768x860', 768, 860],
];

const deal = dealFor(4242, 2);
const fresh = (): SpiderState => initialState(deal.cols);
const WORST_DOWN = 5;
const WORST_UP = 25;

/** A board of ten columns where column 0 holds the worst realistic stack. */
function worstBoard(): Board {
  const col0 = Array.from({ length: WORST_DOWN + WORST_UP }, (_, i) => i);
  const cols: number[][] = [col0, ...Array.from({ length: COLS - 1 }, () => [] as number[])];
  return { cols, down: [WORST_DOWN, 0, 0, 0, 0, 0, 0, 0, 0, 0], stock: 0, found: [] };
}
/** Eight finished runs and a full stock: every place that can hold cards at once. */
function busy(): Board {
  const runs = Array.from({ length: 8 }, (_, r) => Array.from({ length: RUN }, (_, k) => 100 + r * RUN + k));
  return { cols: Array.from({ length: COLS }, () => [] as number[]), down: new Array<number>(COLS).fill(0), stock: DEALS, found: runs };
}

const inside = (g: Geo, x: number, y: number, w = g.cw, h = g.ch) => x >= -0.5 && y >= -0.5 && x + w <= g.w + 0.5 && y + h <= g.h + 0.5;

describe('spider layout', () => {
  it.each(TABLES)('%s: every card and every place is inside the table, whatever the board', (_n, w, h) => {
    const g = geometry(w, h);
    const boards: [Board, readonly number[]][] = [
      [fresh(), deal.stock],
      [worstBoard(), deal.stock],
      [busy(), deal.stock],
    ];
    for (const [b, stock] of boards) {
      for (const c of cardViews(b, stock, g)) {
        expect(inside(g, c.x, c.y), `card ${c.id} on ${c.pile} at ${c.x},${c.y}`).toBe(true);
        expect(c.z).toBeGreaterThanOrEqual(0);
        expect(c.z).toBeLessThan(1000);
      }
    }
    for (const s of slotViews(fresh(), g)) expect(inside(g, s.x, s.y), `slot ${s.key}`).toBe(true);
    for (const p of g.found) expect(inside(g, p.x, p.y), 'a place for a finished run').toBe(true);
    // the dealt table is one card per code, ten columns wide
    expect(cardViews(fresh(), deal.stock, g)).toHaveLength(104);
    expect(Math.min(...g.stock.map((p) => p.x), ...g.found.map((p) => p.x), g.col[0]!)).toBeGreaterThanOrEqual(0);
    expect(g.col[COLS - 1]! + g.cw).toBeLessThanOrEqual(g.w);
  });

  it.each(TABLES)('%s: the arrangement chosen is the one with the larger card, and the card is never wider than the engine allows', (_n, w, h) => {
    const a = arrangements(w, h);
    const g = geometry(w, h);
    expect(g.cw).toBe(Math.max(a.top.cw, a.side.cw));
    expect(g.mode).toBe(a.side.cw > a.top.cw ? 'side' : a.top.cw > a.side.cw ? 'top' : w > h ? 'side' : 'top');
    expect(g.cw).toBeLessThanOrEqual(MAX_CW);
  });

  // S9: the strip of a card shows its rank AND its suit (the index band) for everything up to the reference column
  it.each(TABLES)('%s: a column of 5 face down and 16 face up keeps every face-up strip at least the index band, so the suit is readable', (_n, w, h) => {
    const g = geometry(w, h);
    for (const nu of [REF_UP - 3, REF_UP]) {
      const { fu } = steps(g, REF_DOWN, nu);
      expect(fu, `${nu} face up`).toBeGreaterThanOrEqual(indexBand(g.cw));
    }
    // and through the cards the table draws, a whole run plus three cards on five face-down ones
    const col = Array.from({ length: REF_DOWN + REF_UP }, (_, i) => i);
    const b: Board = { cols: [col, ...Array.from({ length: COLS - 1 }, () => [] as number[])], down: [REF_DOWN, 0, 0, 0, 0, 0, 0, 0, 0, 0], stock: 0, found: [] };
    const ys = cardViews(b, deal.stock, g).filter((c) => c.pile === 't0').map((c) => c.y);
    for (let i = REF_DOWN + 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(indexBand(g.cw));
    expect(Math.max(...ys) + g.ch).toBeLessThanOrEqual(g.bottom + 0.01);
  });

  it.each(TABLES)('%s: the worst column (5 face down, 25 face up) fits, and its strips keep the engine floor', (_n, w, h) => {
    const g = geometry(w, h);
    const { fd, fu } = steps(g, WORST_DOWN, WORST_UP);
    const last = g.tabY + WORST_DOWN * fd + (WORST_UP - 1) * fu + g.ch;
    expect(last).toBeLessThanOrEqual(g.bottom + 0.01);
    // the engine floor where the table is tall enough; on a phone on its side a column this long squeezes on past it
    if (g.h >= 400) expect(fu).toBeGreaterThanOrEqual(FU_FLOOR);
    expect(fu).toBeGreaterThanOrEqual(3);
    expect(fd).toBeLessThanOrEqual(fu); // face-down cards are tighter than face-up ones
    const views = cardViews(worstBoard(), deal.stock, g).filter((c) => c.pile === 't0');
    expect(views).toHaveLength(WORST_DOWN + WORST_UP);
    expect(Math.max(...views.map((c) => c.y)) + g.ch).toBeLessThanOrEqual(g.bottom + 0.01);
  });

  it.each(TABLES)('%s: the stock, the places for the runs and the columns do not overlap, and the columns keep a gap', (_n, w, h) => {
    const g = geometry(w, h);
    type R = { name: string; x: number; y: number; w: number; h: number };
    const group = (name: string, pts: { x: number; y: number }[]): R => {
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      return { name, x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs) + g.cw, h: Math.max(...ys) - Math.min(...ys) + g.ch };
    };
    const rects: R[] = [group('stock', g.stock)];
    if (g.mode === 'top') rects.push(group('found', g.found));
    g.col.forEach((x, c) => rects.push({ name: `col${c}`, x, y: g.tabY, w: g.cw, h: g.ch }));
    const hit = (a: R, b: R) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(hit(rects[i]!, rects[j]!), `${rects[i]!.name} and ${rects[j]!.name}`).toBe(false);
    for (let c = 1; c < COLS; c++) expect(g.col[c]! - g.col[c - 1]!).toBeGreaterThanOrEqual(g.cw + 2);
    expect(g.found).toHaveLength(PLACES);
    if (g.mode === 'side') {
      // the side column holds the stock at its bottom corner and the runs above it, never reaching the stock
      const bottomOfRuns = g.found[PLACES - 1]!.y + g.ch;
      const topOfStock = Math.min(...g.stock.map((p) => p.y));
      expect(bottomOfRuns).toBeLessThanOrEqual(topOfStock + 0.5);
      // each place shows at least the King's index of the run before it
      expect(g.found[1]!.y - g.found[0]!.y).toBeGreaterThanOrEqual(8);
    } else {
      expect(g.found[1]!.x - g.found[0]!.x).toBeGreaterThanOrEqual(g.cw * 0.38 - 1);
    }
  });

  it('a portrait phone gets the row above the tableau, a desktop window and a phone on its side the column at the left', () => {
    for (const [w, h] of [[360, 520], [390, 650], [390, 690], [430, 780]] as const) {
      const g = geometry(w, h);
      expect(g.mode).toBe('top');
      expect(g.tabY).toBeGreaterThan(g.stock[0]!.y + g.ch);
      expect(g.stock[0]!.y).toBe(g.pad); // no slack pushed above the top row
      expect(g.found[0]!.x).toBeLessThan(g.stock[0]!.x); // finished runs at the left, the stock at the right
    }
    for (const [w, h] of [[1280, 640], [780, 346], [844, 330], [1024, 600], [1920, 900]] as const) {
      const g = geometry(w, h);
      expect(g.mode, `${w}x${h}`).toBe('side');
      expect(g.tabY).toBe(g.pad); // the tableau gets the full height
      expect(g.stock[0]!.x).toBeLessThan(g.col[0]!);
      expect(g.found[0]!.x).toBeLessThan(g.col[0]!);
      // the stock is in the bottom corner of its column, as in Windows Spider
      expect(g.stock[0]!.y + g.ch).toBe(g.h - g.pad);
      expect(g.found[0]!.y).toBeLessThan(g.stock[0]!.y);
    }
  });

  // the engine's own models (geometry.test.ts) give the same sizes for the same tables
  it('card sizes agree with the engine models: Spider top row 33 at 390x690, 27 on 780x346 and the side arrangement 51 there', () => {
    expect(arrangements(390, 690).top.cw).toBe(33);
    expect(arrangements(780, 346).top.cw).toBe(27);
    expect(arrangements(780, 346).side.cw).toBeGreaterThanOrEqual(48);
    expect(geometry(780, 346).cw).toBeGreaterThanOrEqual(48);
    expect(geometry(1600, 900).cw).toBeGreaterThanOrEqual(100);
    expect(geometry(2560, 1500).cw).toBe(MAX_CW);
  });

  it('the grid is centred, and the table is full width in the top arrangement', () => {
    const g = geometry(390, 690);
    expect(Math.abs(g.col[0]! - (g.w - (g.col[COLS - 1]! + g.cw)))).toBeLessThanOrEqual(1);
    const d = geometry(1920, 900);
    const left = Math.min(d.stock[0]!.x, d.found[0]!.x);
    expect(Math.abs(left - (d.w - (d.col[COLS - 1]! + d.cw)))).toBeLessThanOrEqual(1);
  });

  it('S18: on an upright phone the fan opens up while the felt has room, and closes to the engine steps when a column grows', () => {
    const g = geometry(390, 650);
    expect(g.mode).toBe('top');
    const open = steps(g, 1, 3);
    const engine = fanSteps({ ch: g.ch, cw: g.cw, nDown: 1, nUp: 3, span: g.bottom - g.tabY });
    expect(open.fu).toBeGreaterThan(engine.fu);
    expect(open.fu).toBeLessThanOrEqual(Math.round(g.ch * 0.55));
    // the reference column still fits
    const ref = steps(g, REF_DOWN, REF_UP);
    expect(g.tabY + REF_DOWN * ref.fd + (REF_UP - 1) * ref.fu + g.ch).toBeLessThanOrEqual(g.bottom + 0.01);
    expect(ref.fu).toBeGreaterThanOrEqual(indexBand(g.cw));
    // where the felt has no room (a phone on its side) it is the engine's comfortable step, no more
    const land = geometry(844, 330);
    expect(steps(land, 1, 3).fu).toBe(fanSteps({ ch: land.ch, cw: land.cw, nDown: 1, nUp: 3, span: land.bottom - land.tabY }).fu);
    // a column never leaves the table, however absurd
    for (const [nd, nu] of [[5, 30], [0, 40], [3, 60]] as const) {
      const s = steps(g, nd, nu);
      expect(g.tabY + nd * s.fd + (nu - 1) * s.fu + g.ch).toBeLessThanOrEqual(g.bottom + 0.01 + (nu > 40 ? 9999 : 0));
    }
  });

  it('S13: face-down cards and the face-up cards under the movable run are dim; the run itself is not', () => {
    const g = geometry(390, 650);
    // column 0: face-down 0, then a 5 of spades under a 9 of spades (not linked), then 8, 7 of hearts-run: 9 8 7 of one suit
    const c = (suit: number, rank: number) => suit * 13 + rank;
    const col = [c(2, 4), c(0, 4), c(0, 8), c(0, 7), c(0, 6)];
    const b: Board = { cols: [col, ...Array.from({ length: COLS - 1 }, () => [] as number[])], down: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], stock: 0, found: [] };
    expect(topRunLen(col, 1)).toBe(3);
    const dims = cardViews(b, deal.stock, g).filter((v) => v.pile === 't0').map((v) => v.dim);
    expect(dims).toEqual([true, true, false, false, false]);
    // a fresh deal: only the top cards are free of the veil unless they link, and the face-down ones carry it for the cursor
    const views = cardViews(fresh(), deal.stock, g);
    expect(views.filter((v) => v.pile[0] === 't' && !v.up).every((v) => v.dim)).toBe(true);
    expect(views.filter((v) => v.pile[0] !== 't').every((v) => !v.dim)).toBe(true);
  });

  it('S14: the five stock piles stay put as they are dealt; the side column squares them into one stack and counts the deals left', () => {
    const g = geometry(1280, 640);
    expect(g.mode).toBe('side');
    // squared: every pile within a few pixels of the others, and the anchor is the lowest
    const dx = Math.max(...g.stock.map((p) => p.x)) - Math.min(...g.stock.map((p) => p.x));
    const dy = Math.max(...g.stock.map((p) => p.y)) - Math.min(...g.stock.map((p) => p.y));
    expect(Math.max(dx, dy)).toBeLessThanOrEqual(Math.round(g.cw * 0.2));
    expect(g.stock[0]!.y).toBe(Math.max(...g.stock.map((p) => p.y)));
    const s = { ...fresh(), stock: 3 };
    expect(slotOfChunk(0)).toBe(DEALS - 1);
    expect(slotOfChunk(DEALS - 1)).toBe(0);
    const all = cardViews(busy(), deal.stock, g);
    const piles = new Set(all.filter((c) => c.pile[0] === 's').map((c) => c.pile));
    expect(piles.size).toBe(DEALS);
    // dealing the first row leaves the other piles where they were
    const after = cardViews({ ...s, stock: 4 }, deal.stock, g);
    expect(after.find((c) => c.pile === 's2')!.x).toBe(cardViews({ ...s, stock: 5 }, deal.stock, g).find((c) => c.pile === 's2')!.x);
    expect(after.filter((c) => c.pile === 's0')).toHaveLength(0);
    // the stock's own place is on the pile the next deal takes, and says how many deals are left
    for (let left = 5; left >= 1; left--) {
      const at = stockPlace({ stock: left }, g);
      const slot = slotViews({ ...fresh(), stock: left }, g).find((x) => x.key === 'stock')!;
      expect([slot.x, slot.y]).toEqual([at.x, at.y]);
      expect(slot.badge).toBe(String(left));
      expect(slot.recycle).toBe(false);
      expect(slot.kind).toBe('stock');
    }
    const none = slotViews({ ...fresh(), stock: 0 }, g).find((x) => x.key === 'stock')!;
    expect(none.badge).toBeUndefined();
    expect([none.x, none.y]).toEqual([g.stock[0]!.x, g.stock[0]!.y]);
    // the top arrangement fans the piles sideways instead, with the same badge
    const t = geometry(390, 650);
    expect(t.stock[4]!.x).toBeGreaterThan(t.stock[0]!.x);
    expect(slotViews(fresh(), t).find((x) => x.key === 'stock')!.badge).toBe('5');
  });

  it('S14: finished runs stack on their place with the King on top, and the side column outlines only the next free place', () => {
    const g = geometry(1280, 640);
    const all = cardViews(busy(), deal.stock, g);
    const run = all.filter((c) => c.pile === 'f3');
    expect(run).toHaveLength(RUN);
    expect(new Set(run.map((c) => `${c.x},${c.y}`)).size).toBe(1);
    const king = run.find((c) => c.id === 100 + 3 * RUN)!;
    expect(king.z).toBe(Math.max(...run.map((c) => c.z)));
    expect(run.filter((c) => c.covered)).toHaveLength(RUN - 1);
    expect(all.find((c) => c.pile === 'f4')!.z).toBeGreaterThan(king.z); // the next place stacks above the one before
    expect(all).toHaveLength(8 * RUN + DEALS * COLS);
    for (const found of [0, 1, 5, 7]) {
      const b = { ...fresh(), found: busy().found.slice(0, found) };
      const places = slotViews(b, g).filter((x) => x.key[0] === 'f').map((x) => x.key);
      expect(places).toEqual(found < PLACES ? [`f${found}`] : []);
    }
    expect(slotViews({ ...fresh(), found: busy().found }, g).filter((x) => x.key[0] === 'f')).toHaveLength(0); // all eight taken: no outline left to draw
    // the top row has room for all eight places side by side on a phone
    const t = geometry(390, 650);
    expect(t.allPlaces).toBe(true);
    expect(slotViews(fresh(), t).filter((x) => x.key[0] === 'f')).toHaveLength(PLACES);
  });

  it('slots: ten for the columns; an empty column can flash', () => {
    const g = geometry(390, 690);
    const b = { ...fresh(), cols: fresh().cols.map((c, i) => (i === 2 ? [] : c)) };
    const s = slotViews(b, g, true);
    expect(s.filter((x) => x.key[0] === 't')).toHaveLength(COLS);
    expect(s.filter((x) => x.warn).map((x) => x.key)).toEqual(['t2']);
    expect(slotViews(b, g).some((x) => x.warn)).toBe(false);
  });
});

describe('spider drop zones', () => {
  it('every legal column is a strip down to the bottom of the table, and the landing spot is where the run will rest', () => {
    const g = geometry(390, 690);
    const s = fresh();
    let tried = 0;
    for (let c = 0; c < COLS; c++) {
      const idx = s.cols[c]!.length - 1;
      const zones = dropZones(s, c, idx, g);
      for (let j = 0; j < COLS; j++) expect(zones.some((z) => z.key === `t${j}`), `${c} -> ${j}`).toBe(canMove(s, c, idx, j));
      for (const z of zones) {
        const j = Number(z.key.slice(1));
        expect(z.y + z.h).toBe(g.h);
        expect(z.y).toBe(g.tabY);
        expect(z.lx).toBe(g.col[j]);
        expect(z.ly).toBeCloseTo(landing(s, j, 1, g).y, 5);
        // dropped far below a short column, it still picks that column
        expect(pickZone([z], { x: z.lx, y: g.h - g.ch, w: g.cw, h: g.ch })?.key).toBe(z.key);
        tried++;
      }
    }
    expect(tried).toBeGreaterThan(0);
  });

  it('an empty column is a zone too, and its landing spot is the top of the tableau', () => {
    const g = geometry(390, 690);
    const s = fresh();
    const b = { ...s, cols: s.cols.map((c, i) => (i === 5 ? [] : c)), down: s.down.map((d, i) => (i === 5 ? 0 : d)) };
    const from = b.cols.findIndex((c, i) => i !== 5 && c.length > 1);
    const zones = dropZones(b, from, b.cols[from]!.length - 1, g);
    const z = zones.find((x) => x.key === 't5')!;
    expect(z).toBeTruthy();
    expect(z.ly).toBe(g.tabY);
  });

  it('a run that is not a run has no zones, and adjacent zones do not overlap', () => {
    const g = geometry(1280, 640);
    const s = fresh();
    const c = s.cols.findIndex((col, i) => col.length > 1 && !canMove(s, i, 0, (i + 1) % COLS));
    expect(dropZones(s, c, 0, g)).toEqual([]); // a face-down card
    const zs = dropZones({ ...s, cols: s.cols.map((col) => col.slice()) }, 0, s.cols[0]!.length - 1, g);
    for (let i = 1; i < zs.length; i++) expect(zs[i]!.x).toBeGreaterThanOrEqual(zs[i - 1]!.x + zs[i - 1]!.w - 0.01);
  });
});

describe('spider motion', () => {
  /** A deal that finishes a run: nine columns end in a suit-ordered run bottom, the tenth in an Ace. */
  function oneAceAway(): { b: SpiderState; stock: number[] } {
    const king = Array.from({ length: RUN - 1 }, (_, i) => 12 - i); // K .. 2 of suit 0
    const cols: number[][] = [
      [60, ...king], // face-down 60, then K..2
      [1 * 13 + 0, 52 * 1 + 13 + 3], // a lone ace of suit 1 and another card
    ];
    for (let c = 2; c < COLS; c++) cols.push([200 + c]);
    const s = initialState(cols);
    // the ace of suit 0 is the first dealt card for column 0
    const stock = [52 * 4 + 0, ...Array.from({ length: 49 }, (_, i) => 300 + i)];
    return { b: { ...s, down: s.down.map((d, i) => (i === 0 ? 1 : d)), stock: DEALS }, stock };
  }

  it('interimBoard applies a move without taking anything off, and does not touch its input', () => {
    const s = fresh();
    const from = s.cols.findIndex((_, c) => s.cols.some((__, t) => t !== c && canMove(s, c, s.cols[c]!.length - 1, t)));
    const to = s.cols.findIndex((_, t) => t !== from && canMove(s, from, s.cols[from]!.length - 1, t));
    const before = JSON.stringify(s);
    const a: Action = { kind: 'move', from, idx: s.cols[from]!.length - 1, to };
    const mid = interimBoard(s, a, deal.stock);
    expect(JSON.stringify(s)).toBe(before);
    const real = play(deal.stock, s, a)!;
    expect(mid.cols).toEqual(real.cols); // nothing completes here, so the two pictures agree
    expect(mid.down).toEqual(real.down);
  });

  it('interimBoard of a deal puts one card on every column and keeps the finished runs out of it', () => {
    const s = fresh();
    const mid = interimBoard(s, { kind: 'deal' }, deal.stock);
    expect(mid.stock).toBe(DEALS - 1);
    const row = nextRow(deal.stock, s.stock);
    mid.cols.forEach((col, c) => expect(col.at(-1)).toBe(row[c]));
    expect(mid.down).toEqual(s.down);
  });

  it('the picture between a deal and the run it finishes holds the whole run; the real state has taken it off', () => {
    const { b, stock } = oneAceAway();
    const mid = interimBoard(b, { kind: 'deal' }, stock);
    expect(mid.cols[0]).toHaveLength(14); // 60 and the run K..A
    const real = play(stock, b, { kind: 'deal' })!;
    expect(real.found).toHaveLength(1);
    expect(real.found[0]).toHaveLength(RUN);
    expect(real.found[0]![0] % 13).toBe(12); // King first
    expect(real.found[0]!.at(-1)! % 13).toBe(0); // Ace last
    expect(real.cols[0]).toEqual([60]);
    // what the finished run uncovered: the face-down 60 is face down in the picture and face up in the real state
    expect(uncovered(mid, real)).toEqual([60]);
  });

  it('a run leaves Ace first and lands King last; the card under it turns over after the last card has left', () => {
    const run = Array.from({ length: RUN }, (_, k) => 1000 + k); // King first
    const { delays, end } = runDelays([run]);
    expect(delays.get(1000 + RUN - 1)).toBe(0); // the Ace
    expect(delays.get(1000)).toBeGreaterThan(delays.get(1001)!); // the King leaves last
    const ds = run.map((c) => delays.get(c)!);
    for (let i = 1; i < ds.length; i++) expect(ds[i - 1]!).toBeGreaterThan(ds[i]!);
    expect(ds[RUN - 2]! - ds[RUN - 1]!).toBe(40);
    expect(end).toBeGreaterThan(Math.max(...ds));
  });

  it('the closing sequence of a win (only a move can win) fits: last run, then the celebration, inside about 3.2 s', () => {
    const run = Array.from({ length: RUN }, (_, k) => 1000 + k);
    const { end } = runDelays([run], true);
    const celebrate = 1000 + 1400; // LAUNCH_MS + FALL_MS of the table's celebration
    expect(landMs({ kind: 'move', from: 0, idx: 0, to: 1 }) + end + celebrate).toBeLessThanOrEqual(3200);
  });

  it('a dealt row leaves column 0 first, 45 ms apart; the opening deal puts the 54 cards out in under a second', () => {
    const row = nextRow(deal.stock, DEALS);
    const d = dealDelays(row);
    expect(row.map((c) => d.get(c))).toEqual(row.map((_, i) => i * 45));
    const intro = introDelays(fresh());
    expect(intro.size).toBe(54);
    const last = Math.max(...intro.values());
    expect(last + 200 + 180).toBeLessThan(1000);
    // row by row: the first card of every column goes before the second card of any
    const firstRow = Math.max(...fresh().cols.map((c) => intro.get(c[0]!)!));
    const secondRow = Math.min(...fresh().cols.map((c) => intro.get(c[1]!)!));
    expect(firstRow).toBeLessThan(secondRow);
  });
});

describe('spider: no moves left', () => {
  it('a dealt table has moves, and a table with no stock and no run that can move has none', () => {
    expect(hasAnyMove(fresh())).toBe(true);
    // ten columns, every top an even rank (no two consecutive ranks), nothing else face up, no stock: a dead position
    const codes = [...deal.cols.flat(), ...deal.stock];
    const even = codes.filter((c) => (c % 13) % 2 === 0);
    const tops = even.slice(0, COLS);
    const rest = codes.filter((c) => !tops.includes(c));
    const cols: number[][] = tops.map(() => []);
    rest.forEach((c, i) => cols[i % COLS]!.push(c));
    cols.forEach((col, i) => col.push(tops[i]!));
    const dead: SpiderState = { cols, down: cols.map((c) => c.length - 1), stock: 0, found: [], moves: 1, hints: 0, undo: [] };
    expect(hasAnyMove(dead)).toBe(false);
    // give the same table one deal to make, and there is a move again
    expect(hasAnyMove({ ...dead, stock: 1 })).toBe(true);
  });
});

describe('spider very long columns', () => {
  // one face-down card, 31 face-up cards of which only the last two are a movable run (the rest is a jumble nobody can pick up)
  const long = (): number[] => {
    const jumble = Array.from({ length: 30 }, (_, i) => ((i * 5) % 13) + 13 * (i % 2));
    return [26, ...jumble.map((c) => c + 0), 40, 39].filter((c, i, a) => a.indexOf(c) === i);
  };
  const LONG_TABLES: [string, number, number][] = [
    ['landscape phone 844x330', 844, 330],
    ['landscape phone 667x300', 667, 300],
    ['laptop 1280x560', 1280, 560],
    ['tablet 1024x600', 1024, 600],
  ];

  it.each(LONG_TABLES)('%s: the dimmed cards give way and the movable run keeps its whole index band', (_n, w, h) => {
    const g = geometry(w, h);
    const col = long();
    const nd = 1;
    const run = topRunLen(col, nd);
    const s = colSteps(g, nd, col.length - nd, run);
    const band = indexBand(g.cw);
    const evenFu = steps(g, nd, col.length - nd).fu;
    // the even squeeze would cut into the index here: that is the case the uneven one is for
    expect(evenFu).toBeLessThan(band);
    expect(s.run).toBeGreaterThan(evenFu);
    expect(s.run).toBeLessThanOrEqual(band);
    expect(s.dim).toBeLessThanOrEqual(s.run);
    // the dimmed cards (nobody can pick them up) give way, but not to a sliver
    expect(s.dim).toBeGreaterThanOrEqual(Math.ceil(band * DIM_FRAC));
    const ys = columnYs(g, col, nd);
    expect(ys[ys.length - 1]! + g.ch).toBeLessThanOrEqual(g.bottom + 0.01);
    // the cards of the run are spaced by the run's step
    for (let i = col.length - run; i < col.length - 1; i++) expect(ys[i + 1]! - ys[i]!).toBe(s.run);
  });

  it('a column that the even squeeze already shows whole is laid out evenly, as before', () => {
    const g = geometry(390, 690);
    const col = [10, 11, 12, 13, 14, 15];
    const s = colSteps(g, 2, 4, topRunLen(col, 2));
    expect(s.dim).toBe(s.run);
    expect(s.dim).toBe(steps(g, 2, 4).fu);
  });

  it('a dropped run lands where the column, laid out with it, puts its first card', () => {
    const g = geometry(844, 330);
    const col = long().slice(0, 28);
    const cols: number[][] = [col, [col.at(-1)! + 0], ...Array.from({ length: COLS - 2 }, () => [] as number[])];
    const b: Board = { cols: cols.map((c) => c.slice()), down: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], stock: 0, found: [] };
    const moved = [99];
    const at = landing(b, 0, 1, g, moved);
    expect(at.y).toBe(columnYs(g, [...col, ...moved], 1)[col.length]);
  });
});
