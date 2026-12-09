/**
 * Pure layout maths for the Klondike table: where every card sits for a given table size, and where a dragged run may
 * land. No DOM. Two arrangements, and `geometry` takes whichever gives the bigger cards:
 *   classic  stock and waste top left, the four foundations top right, the seven columns below (phones upright, desktops)
 *   side     a phone on its side: stock above waste in a column at the left, the foundations in a column at the right
 *            (overlapping vertically when the height is short), the seven columns between them using the full height
 * Everything is anchored to the TOP of the table; a column that grows compresses its fan instead of leaving the table.
 */
import { CARD_RATIO } from '../../lib/cards/geometry';
import type { CardView, DropZone, SlotView } from '../../lib/cards/types';
import { COLS, SUITS, cardOf, options, rankOf, sourceCard, suitOf } from '../../../../games/klondike/rules';
import type { KState, Source } from '../../../../games/klondike/rules';

export interface Pt {
  x: number;
  y: number;
}

export interface Geo {
  mode: 'classic' | 'side';
  w: number;
  h: number;
  cw: number;
  ch: number;
  pad: number;
  gap: number;
  /** x of the seven columns. */
  col: number[];
  /** y of the first card of every column. */
  tabY: number;
  /** Lowest edge a tableau card may reach. */
  bottom: number;
  stock: Pt;
  waste: Pt;
  /** Offset between the last three waste cards in draw 3. */
  wasteStep: Pt;
  found: Pt[];
  /** Preferred steps of a face-down and a face-up card in a column, and the least they compress to. */
  fd: number;
  fu: number;
  fdMin: number;
  fuMin: number;
}

/** A card is never wider than this, however big the window (about 120 px on a desktop). */
export const MAX_CW = 120;
const MIN_CW = 24;
const FD_MIN = 6;
const FU_MIN = 14;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const sizeOf = (cw: number): number => Math.round(cw * CARD_RATIO);

function fans(ch: number): { fd: number; fu: number } {
  return { fd: Math.max(FD_MIN, Math.round(ch * 0.17)), fu: Math.max(FU_MIN, Math.round(ch * 0.32)) };
}

function classic(w: number, h: number): Geo {
  const pad = clamp(Math.round(w * 0.012), 4, 12);
  const gap = clamp(Math.round(w * 0.012), 3, 14);
  let cw = Math.min(MAX_CW, Math.floor((w - 2 * pad - 6 * gap) / 7));
  let rg = 8;
  for (; cw > MIN_CW; cw--) {
    const ch = sizeOf(cw);
    rg = clamp(Math.round(ch * 0.08), 6, 14);
    if (pad + ch + rg + ch + 6 * FD_MIN + 12 * FU_MIN + pad <= h) break;
  }
  cw = Math.max(MIN_CW, cw);
  const ch = sizeOf(cw);
  rg = clamp(Math.round(ch * 0.08), 6, 14);
  const x0 = Math.round((w - (7 * cw + 6 * gap)) / 2);
  const col = Array.from({ length: COLS }, (_, c) => x0 + c * (cw + gap));
  const topY = pad;
  return {
    mode: 'classic',
    w,
    h,
    cw,
    ch,
    pad,
    gap,
    col,
    tabY: topY + ch + rg,
    bottom: h - pad,
    stock: { x: col[0]!, y: topY },
    waste: { x: col[1]!, y: topY },
    wasteStep: { x: Math.round(cw * 0.45), y: 0 },
    found: Array.from({ length: SUITS }, (_, s) => ({ x: col[3 + s]!, y: topY })),
    ...fans(ch),
    fdMin: FD_MIN,
    fuMin: FU_MIN,
  };
}

function side(w: number, h: number): Geo {
  const pad = clamp(Math.round(Math.min(w, h) * 0.02), 4, 10);
  const gap = clamp(Math.round(w * 0.007), 3, 8);
  const g2 = gap * 2;
  let cw = Math.min(MAX_CW, Math.floor((w - 2 * pad - 2 * g2 - 6 * gap) / 9));
  const fit = (c: number): boolean => {
    const ch = sizeOf(c);
    const vg = clamp(Math.round(ch * 0.06), 4, 10);
    const wf = Math.max(10, Math.round(ch * 0.16));
    return pad + ch + 6 * FD_MIN + 12 * FU_MIN + pad <= h && pad + ch + vg + ch + 2 * wf + pad <= h;
  };
  while (cw > MIN_CW && !fit(cw)) cw--;
  cw = Math.max(MIN_CW, cw);
  const ch = sizeOf(cw);
  const vg = clamp(Math.round(ch * 0.06), 4, 10);
  const wf = Math.max(10, Math.round(ch * 0.16));
  const total = 9 * cw + 6 * gap + 2 * g2;
  const x0 = Math.round((w - total) / 2);
  const col = Array.from({ length: COLS }, (_, c) => x0 + cw + g2 + c * (cw + gap));
  const rightX = col[6]! + cw + g2;
  const step = Math.min(ch + vg, Math.floor((h - 2 * pad - ch) / 3));
  return {
    mode: 'side',
    w,
    h,
    cw,
    ch,
    pad,
    gap,
    col,
    tabY: pad,
    bottom: h - pad,
    stock: { x: x0, y: pad },
    waste: { x: x0, y: pad + ch + vg },
    wasteStep: { x: 0, y: wf },
    found: Array.from({ length: SUITS }, (_, s) => ({ x: rightX, y: pad + s * step })),
    ...fans(ch),
    fdMin: FD_MIN,
    fuMin: FU_MIN,
  };
}

/** The layout for a table of this size: the arrangement that gives the larger cards (classic when they tie). */
export function geometry(w: number, h: number): Geo {
  const a = classic(w, h);
  const b = side(w, h);
  return b.cw > a.cw ? b : a;
}

/** Vertical step between face-down and face-up cards of a column, compressed so the column fits. */
export function steps(g: Geo, nDown: number, nUp: number): { fd: number; fu: number } {
  const span = g.bottom - g.tabY - g.ch;
  let fu = g.fu;
  let fd = g.fd;
  if (nUp > 1 && nDown * fd + (nUp - 1) * fu > span) fu = Math.max(g.fuMin, Math.min(fu, (span - nDown * fd) / (nUp - 1)));
  if (nDown * fd + Math.max(0, nUp - 1) * fu > span && nDown > 0) fd = Math.max(g.fdMin, Math.min(fd, (span - Math.max(0, nUp - 1) * fu) / nDown));
  return { fd, fu };
}

export const colOf = (pile: string): number => Number(pile.slice(1));

/** All 52 cards as the table wants them, indexed by card code. */
export function cardViews(s: KState, draw: number, g: Geo): CardView[] {
  const out: CardView[] = new Array(52);
  const put = (code: number, v: Omit<CardView, 'id' | 'rank' | 'suit'>): void => {
    out[code] = { id: code, rank: rankOf(code) - 1, suit: suitOf(code), ...v };
  };
  for (let c = 0; c < COLS; c++) {
    const col = s.tab[c]!;
    const nd = s.down[c]!;
    const { fd, fu } = steps(g, nd, col.length - nd);
    let y = g.tabY;
    for (let i = 0; i < col.length; i++) {
      put(col[i]!, { x: g.col[c]!, y, z: 10 + i, up: i >= nd, pile: `t${c}`, idx: i });
      y += i < nd ? fd : fu;
    }
  }
  for (let su = 0; su < SUITS; su++) {
    for (let r = 1; r <= s.found[su]!; r++) put(cardOf(su, r), { x: g.found[su]!.x, y: g.found[su]!.y, z: 100 + su * 20 + r, up: true, pile: `f${su}`, idx: r - 1, covered: r < s.found[su]! });
  }
  s.stock.forEach((card, i) => put(card, { x: g.stock.x, y: g.stock.y, z: 10 + i, up: false, pile: 'stock', idx: i, covered: i < s.stock.length - 1 }));
  const n = s.waste.length;
  s.waste.forEach((card, i) => {
    const k = draw === 3 ? Math.max(0, i - (n - 3)) : 0; // 0,1,2 for the last three
    put(card, { x: g.waste.x + k * g.wasteStep.x, y: g.waste.y + k * g.wasteStep.y, z: 10 + i, up: true, pile: 'waste', idx: i, covered: i < n - (draw === 3 ? 3 : 1) });
  });
  return out;
}

/** The outlined places: seven for the columns (a king goes on an empty one), four foundations, the stock. */
export function slotViews(s: KState, g: Geo): SlotView[] {
  const out: SlotView[] = [];
  for (let c = 0; c < COLS; c++) out.push({ key: `t${c}`, x: g.col[c]!, y: g.tabY, kind: 'empty', label: 'K' });
  for (let su = 0; su < SUITS; su++) out.push({ key: `f${su}`, x: g.found[su]!.x, y: g.found[su]!.y, kind: 'foundation', suit: su });
  out.push({ key: 'stock', x: g.stock.x, y: g.stock.y, kind: 'stock', label: s.stock.length ? String(s.stock.length) : undefined });
  return out;
}

/** Where the first card of a run dropped on column `col` would come to rest (the column compresses to take it). */
export function landing(s: KState, col: number, run: number, g: Geo): Pt {
  const len = s.tab[col]!.length;
  const nd = s.down[col]!;
  const { fd, fu } = steps(g, nd, len - nd + run);
  return { x: g.col[col]!, y: g.tabY + nd * fd + (len - nd) * fu };
}

/**
 * The legal destinations for the run that starts at `src`. A column is a whole strip down to the bottom of the table
 * (so dropping below a short column works); the foundations are one zone: the card goes to its own suit.
 */
export function dropZones(s: KState, src: Source, g: Geo): DropZone[] {
  const card = sourceCard(s, src);
  if (card < 0) return [];
  const run = src.k === 't' ? s.tab[src.col]!.length - src.idx : 1;
  const zones: DropZone[] = [];
  for (const o of options(s, src)) {
    if (o.dest.k === 'f') {
      const m = Math.ceil(g.cw * 0.2);
      const xs = g.found.map((p) => p.x);
      const ys = g.found.map((p) => p.y);
      const x = Math.min(...xs) - m;
      const y = Math.min(...ys) - m;
      const own = g.found[suitOf(card)]!;
      zones.push({ key: 'f', x, y, w: Math.max(...xs) + g.cw + m - x, h: Math.max(...ys) + g.ch + m - y, lx: own.x, ly: own.y });
    } else {
      const j = o.dest.col;
      const at = landing(s, j, run, g);
      zones.push({ key: `t${j}`, x: g.col[j]! - g.gap / 2, y: g.tabY, w: g.cw + g.gap, h: g.h - g.tabY, lx: at.x, ly: at.y });
    }
  }
  return zones;
}
