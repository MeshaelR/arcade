import { describe, expect, it } from 'vitest';
import { dealFor } from '../../../../games/spider/deal';
import { COLS, DEALS, RUN, canMove, hasAnyMove, initialState, nextRow, play } from '../../../../games/spider/rules';
import type { Action, Board, SpiderState } from '../../../../games/spider/rules';
import { pickZone } from '../../lib/cards/geometry';
import { FD_MIN, FU_FLOOR, MAX_CW, PLACES, WORST_DOWN, WORST_UP, arrangements, cardViews, dropZones, geometry, landing, slotOfChunk, slotViews, steps } from './layout';
import type { Geo } from './layout';
import { dealDelays, interimBoard, introDelays, landMs, runDelays, uncovered } from './motion';

// Table sizes (px) the game area gets: the felt itself, header and buttons already taken off.
const TABLES: [string, number, number][] = [
  ['phone 360x520 (small)', 360, 520],
  ['phone 390x690', 390, 690],
  ['phone 430x780', 430, 780],
  ['desktop 1280x640', 1280, 640],
  ['desktop 1600x900', 1600, 900],
  ['phone on its side 780x346', 780, 346],
  ['tablet 1024x600', 1024, 600],
  ['tablet 768x860', 768, 860],
];

const deal = dealFor(4242, 2);
const fresh = (): SpiderState => initialState(deal.cols);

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
    // the dealt table is one card per code, ten columns wide, and centred
    expect(cardViews(fresh(), deal.stock, g)).toHaveLength(104);
    const left = g.col[0]!;
    const right = g.col[COLS - 1]! + g.cw;
    if (g.mode === 'top') expect(Math.abs(left - (g.w - right))).toBeLessThanOrEqual(1);
    expect(Math.min(...g.stock.map((p) => p.x), ...g.found.map((p) => p.x), left)).toBeGreaterThanOrEqual(0);
  });

  it.each(TABLES)('%s: the arrangement chosen is the one with the larger card', (_n, w, h) => {
    const a = arrangements(w, h);
    const g = geometry(w, h);
    expect(g.cw).toBe(Math.max(a.top.cw, a.side.cw));
    expect(g.mode).toBe(a.side.cw > a.top.cw ? 'side' : a.top.cw > a.side.cw ? 'top' : w > h ? 'side' : 'top');
    expect(g.cw).toBeLessThanOrEqual(MAX_CW);
  });

  it.each(TABLES)('%s: the worst column (5 face down, 25 face up) fits, and its strips keep the floor where that is possible', (_n, w, h) => {
    const g = geometry(w, h);
    const { fd, fu } = steps(g, WORST_DOWN, WORST_UP);
    const last = g.tabY + WORST_DOWN * fd + (WORST_UP - 1) * fu + g.ch;
    expect(last).toBeLessThanOrEqual(g.bottom + 0.01);
    // the best any layout could do for this column with the least face-down step
    const possible = Math.floor((g.bottom - g.tabY - g.ch - WORST_DOWN * FD_MIN) / (WORST_UP - 1));
    expect(fu).toBeGreaterThanOrEqual(Math.min(FU_FLOOR, possible));
    expect(fd).toBeLessThanOrEqual(fu); // face-down cards are tighter than face-up ones
    // and through the cards the table would really draw
    const views = cardViews(worstBoard(), deal.stock, g).filter((c) => c.pile === 't0');
    expect(views).toHaveLength(WORST_DOWN + WORST_UP);
    expect(Math.max(...views.map((c) => c.y)) + g.ch).toBeLessThanOrEqual(g.bottom + 0.01);
  });

  it.each(TABLES)('%s: a column of 5 face down and a whole run plus one keeps the floor strip, and the index fits it', (_n, w, h) => {
    const g = geometry(w, h);
    const { fu } = steps(g, 5, RUN + 1);
    expect(fu).toBeGreaterThanOrEqual(FU_FLOOR);
    expect(fu).toBeGreaterThanOrEqual(Math.min(g.fuMin, g.ch * 0.2) - 0.01);
  });

  it.each(TABLES)('%s: stock piles, places and columns do not overlap (foundation places and stock piles may overlap each other)', (_n, w, h) => {
    const g = geometry(w, h);
    type R = { name: string; x: number; y: number; w: number; h: number };
    const group = (name: string, pts: { x: number; y: number }[]): R => {
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      return { name, x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs) + g.cw, h: Math.max(...ys) - Math.min(...ys) + g.ch };
    };
    const rects: R[] = [group('stock', g.stock), group('found', g.found)];
    g.col.forEach((x, c) => rects.push({ name: `col${c}`, x, y: g.tabY, w: g.cw, h: g.ch }));
    const hit = (a: R, b: R) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(hit(rects[i]!, rects[j]!), `${rects[i]!.name} and ${rects[j]!.name}`).toBe(false);
    // columns never touch one another
    for (let c = 1; c < COLS; c++) expect(g.col[c]! - g.col[c - 1]!).toBeGreaterThanOrEqual(g.cw + 2);
    // a foundation place shows enough of its King to read it: the step between places is at least a third of the card
    const step = g.mode === 'top' ? g.found[1]!.x - g.found[0]!.x : g.found[1]!.y - g.found[0]!.y;
    expect(step).toBeGreaterThanOrEqual(g.mode === 'top' ? g.cw * 0.38 - 1 : 10);
    expect(g.found).toHaveLength(PLACES);
  });

  it('a portrait phone gets the row above the tableau, a desktop window and a phone on its side the column at the left', () => {
    for (const [w, h] of [[360, 520], [390, 690], [430, 780]] as const) {
      const g = geometry(w, h);
      expect(g.mode).toBe('top');
      expect(g.tabY).toBeGreaterThan(g.stock[0]!.y + g.ch);
      expect(g.stock[0]!.y).toBe(g.pad); // no slack pushed above the top row
      expect(g.found[0]!.x).toBeLessThan(g.stock[0]!.x); // foundations at the left, the stock at the right
    }
    for (const [w, h] of [[1280, 640], [780, 346], [1024, 600]] as const) {
      const g = geometry(w, h);
      expect(g.mode).toBe('side');
      expect(g.tabY).toBe(g.pad); // the tableau gets the full height
      expect(g.stock[0]!.x).toBeLessThan(g.col[0]!);
      expect(g.found[0]!.x).toBeLessThan(g.col[0]!);
      expect(g.found[0]!.y).toBeGreaterThan(g.stock[DEALS - 1]!.y + g.ch - 1);
    }
    expect(geometry(780, 346).cw).toBeGreaterThanOrEqual(44);
  });

  it('cards are as large as fit: about 120 px on a big desktop, never more; the grid is centred', () => {
    expect(geometry(1600, 900).cw).toBe(120);
    expect(geometry(2560, 1300).cw).toBe(120);
    expect(geometry(1280, 800).cw).toBeGreaterThanOrEqual(100);
    const g = geometry(390, 690);
    expect(Math.abs(g.col[0]! - (g.w - (g.col[COLS - 1]! + g.cw)))).toBeLessThanOrEqual(1);
    // desktop: the side column and the ten columns together are centred
    const d = geometry(1600, 900);
    const span = d.col[COLS - 1]! + d.cw - Math.min(d.stock[0]!.x, d.found[0]!.x);
    expect(Math.abs(Math.min(d.stock[0]!.x, d.found[0]!.x) - (d.w - (Math.min(d.stock[0]!.x, d.found[0]!.x) + span)))).toBeLessThanOrEqual(1);
  });

  it('a column compresses its fan as it grows: face-down first, then face-up, and never below the minimum while it fits', () => {
    const g = geometry(390, 690);
    const roomy = steps(g, 1, 3);
    expect(roomy).toEqual({ fd: g.fd, fu: g.fu });
    // a table that is short for the worst column
    const short: Geo = { ...g, bottom: g.tabY + g.ch + 230 };
    const a = steps(short, 5, 10);
    expect(a.fd).toBeLessThanOrEqual(g.fd);
    const b = steps(short, 5, 20);
    expect(b.fu).toBeLessThan(g.fu);
    expect(b.fd).toBe(FD_MIN);
    expect(b.fu).toBeGreaterThanOrEqual(Math.min(FU_FLOOR, Math.floor((230 - 5 * FD_MIN) / 19)));
    // a column never leaves the table, however absurd
    for (const [nd, nu] of [[5, 30], [0, 40], [3, 60]] as const) {
      const s = steps({ ...g, bottom: g.tabY + g.ch + 120 }, nd, nu);
      expect(nd * s.fd + (nu - 1) * s.fu).toBeLessThanOrEqual(120);
    }
  });

  it('the stock is five piles that overlap and stay put as they are dealt; finished runs stack on their place with the King on top', () => {
    const g = geometry(390, 690);
    const s = { ...fresh(), stock: 3 };
    // chunk 0 is the front pile: dealt first, drawn last
    expect(slotOfChunk(0)).toBe(DEALS - 1);
    expect(slotOfChunk(DEALS - 1)).toBe(0);
    const all = cardViews(busy(), deal.stock, g);
    const piles = new Set(all.filter((c) => c.pile[0] === 's').map((c) => c.pile));
    expect(piles.size).toBe(DEALS);
    const x = (pile: string) => all.find((c) => c.pile === pile)!.x;
    expect(x('s0')).toBeGreaterThan(x('s1'));
    expect(x('s4')).toBe(g.stock[0]!.x);
    // dealing the first row leaves the other piles where they were
    const after = cardViews({ ...s, stock: 4 }, deal.stock, g);
    expect(after.find((c) => c.pile === 's2')!.x).toBe(cardViews({ ...s, stock: 5 }, deal.stock, g).find((c) => c.pile === 's2')!.x);
    expect(after.filter((c) => c.pile === 's0')).toHaveLength(0);
    // a finished run: thirteen cards on one spot, King (first in the list) highest
    const run = all.filter((c) => c.pile === 'f3');
    expect(run).toHaveLength(RUN);
    expect(new Set(run.map((c) => `${c.x},${c.y}`)).size).toBe(1);
    const king = run.find((c) => c.id === 100 + 3 * RUN)!;
    expect(king.z).toBe(Math.max(...run.map((c) => c.z)));
    expect(run.filter((c) => c.covered)).toHaveLength(RUN - 1);
    // the next place is higher than the one before, so overlapping places stack the right way
    expect(all.find((c) => c.pile === 'f4')!.z).toBeGreaterThan(king.z);
    expect(all).toHaveLength(8 * RUN + DEALS * COLS);
  });

  it('slots: ten for the columns, eight for the runs, the stock; an empty column can flash', () => {
    const g = geometry(390, 690);
    const b = { ...fresh(), cols: fresh().cols.map((c, i) => (i === 2 ? [] : c)) };
    const s = slotViews(b, g, true);
    expect(s.filter((x) => x.key[0] === 't')).toHaveLength(COLS);
    expect(s.filter((x) => x.key[0] === 'f')).toHaveLength(PLACES);
    expect(s.find((x) => x.key === 'stock')).toBeTruthy();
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

  it('the closing sequence of a win fits: last run, then the celebration, inside about 3.2 s', () => {
    const run = Array.from({ length: RUN }, (_, k) => 1000 + k);
    const { end } = runDelays([run], true);
    const celebrate = 1000 + 1400; // LAUNCH_MS + FALL_MS of the table's celebration
    expect(landMs({ kind: 'move', from: 0, idx: 0, to: 1 }, true) + end + celebrate).toBeLessThanOrEqual(3200);
    expect(landMs({ kind: 'deal' }, true) + end + celebrate).toBeLessThanOrEqual(3400);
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
