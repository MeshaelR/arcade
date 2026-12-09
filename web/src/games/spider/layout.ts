/**
 * Pure layout maths for the Spider table: where every card sits for a given table size, and where a dragged run may
 * land. No DOM. Ten columns, eight places for finished runs, and the stock as up to five overlapping piles (one per deal
 * left). Two arrangements are computed and `geometry` takes the one that gives the larger card:
 *   top   the foundations at the left and the stock at the right in one row above the tableau (a portrait phone, a tablet)
 *   side  stock and foundations in ONE column at the left, the tableau using the full height (a desktop window, a phone on
 *         its side)
 * Everything is anchored to the TOP of the table. A column that grows compresses its fan instead of leaving the table:
 * face-down cards first (they carry no information), then face-up ones, never below what the index needs where that fits.
 */
import { CARD_RATIO } from '../../lib/cards/geometry';
import type { CardView, DropZone, SlotView } from '../../lib/cards/types';
import { COLS, DEALS, RUN, canMove, rankOf, suitOf } from '../../../../games/spider/rules';
import type { Board } from '../../../../games/spider/rules';

export interface Pt {
  x: number;
  y: number;
}

export interface Geo {
  mode: 'top' | 'side';
  w: number;
  h: number;
  cw: number;
  ch: number;
  pad: number;
  gap: number;
  /** x of the ten columns. */
  col: number[];
  /** y of the first card of every column. */
  tabY: number;
  /** Lowest edge a tableau card may reach. */
  bottom: number;
  /** The five stock piles by slot: slot 0 is the anchor and stays put, slot 4 is the front pile (the next deal). */
  stock: Pt[];
  /** The eight places finished runs go to, in the order they are filled. They may overlap on a narrow table. */
  found: Pt[];
  /** Preferred steps of a face-down and a face-up card in a column. */
  fd: number;
  fu: number;
  /** The least a face-down step compresses to, and the least a face-up strip keeps while the column still fits. */
  fdMin: number;
  fuMin: number;
}

/** A card is never wider than this, however big the window. */
export const MAX_CW = 120;
export const MIN_CW = 22;
export const FD_MIN = 5;
/** The face-up strip never needs to be more than this where it fits (a tiny index is read in 14 px). */
export const FU_FLOOR = 14;
/** The column the card size is chosen for: five face down, a whole king-to-ace run and one more face up. */
export const DESIGN_DOWN = 5;
export const DESIGN_UP = RUN + 1;
/** The worst column the table must still hold without a card leaving it. */
export const WORST_DOWN = 5;
export const WORST_UP = 25;
/** Places for finished runs: eight, one per run of the two decks. */
export const PLACES = 8;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const sizeOf = (cw: number): number => Math.round(cw * CARD_RATIO);
/** The strip a face-up card needs for its rank to be read in full (the index sits in the top 17 to 23 % of the card). */
const fuFloor = (ch: number): number => Math.max(FU_FLOOR, Math.ceil(ch * 0.2));

function margins(w: number): { pad: number; gap: number } {
  return { pad: clamp(Math.round(w * 0.01), 3, 12), gap: clamp(Math.round(w * 0.008), 3, 12) };
}

interface Plan {
  cw: number;
  ch: number;
  pad: number;
  gap: number;
  /** top: gap between the foundation row and the columns; side: width of the lane between the side column and the columns. */
  lane: number;
  /** top: horizontal stock step; side: vertical stock step. */
  ss: number;
  /** step between foundation places (horizontal in top, vertical in side). */
  fs: number;
  /** y of the first foundation place (side only). */
  fy: number;
  tabY: number;
}

/** What the bigger cards cost, per arrangement; null when this card size does not fit the table. */
function plan(mode: 'top' | 'side', cw: number, w: number, h: number): Plan | null {
  const { pad, gap } = margins(w);
  const ch = sizeOf(cw);
  const floor = fuFloor(ch);
  const designHeight = ch + DESIGN_DOWN * FD_MIN + (DESIGN_UP - 1) * floor;
  if (mode === 'top') {
    const grid = COLS * cw + (COLS - 1) * gap;
    if (grid + 2 * pad > w) return null;
    const rg = clamp(Math.round(ch * 0.1), 4, 12);
    const tabY = pad + ch + rg;
    if (tabY + designHeight + pad > h) return null;
    const ss = Math.max(6, Math.round(cw * 0.26));
    const stockW = cw + (DEALS - 1) * ss;
    const rowGap = Math.max(gap, Math.round(cw * 0.3));
    const fs = Math.min(cw + gap, Math.floor((grid - stockW - rowGap - cw) / (PLACES - 1)));
    if (fs < Math.max(8, Math.round(cw * 0.38))) return null;
    return { cw, ch, pad, gap, lane: rowGap, ss, fs, fy: pad, tabY };
  }
  const lane = Math.max(gap * 2, Math.round(cw * 0.14));
  if (cw + lane + COLS * cw + (COLS - 1) * gap + 2 * pad > w) return null;
  if (pad + designHeight + pad > h) return null;
  const ss = Math.max(6, Math.round(ch * 0.1));
  const stockH = ch + (DEALS - 1) * ss;
  const vg = Math.max(gap, Math.round(ch * 0.06));
  const fy = pad + stockH + vg;
  const fs = Math.min(ch + gap, Math.floor((h - pad - fy - ch) / (PLACES - 1)));
  if (fs < Math.max(10, Math.round(ch * 0.16))) return null;
  return { cw, ch, pad, gap, lane, ss, fs, fy, tabY: pad };
}

function largest(mode: 'top' | 'side', w: number, h: number): Plan {
  const { pad, gap } = margins(w);
  for (let cw = Math.min(MAX_CW, Math.floor((w - 2 * pad) / COLS)); cw >= MIN_CW; cw--) {
    const p = plan(mode, cw, w, h);
    if (p) return p;
  }
  // nothing fits (a table far smaller than any phone): the smallest card, laid out anyway
  const cw = MIN_CW;
  const ch = sizeOf(cw);
  const ss = 6;
  return { cw, ch, pad, gap, lane: gap * 2, ss, fs: Math.max(4, Math.min(cw + gap, 8)), fy: pad + ch + 4 * ss + gap, tabY: mode === 'top' ? pad + ch + 4 : pad };
}

function build(mode: 'top' | 'side', p: Plan, w: number, h: number): Geo {
  const { cw, ch, pad, gap } = p;
  const grid = COLS * cw + (COLS - 1) * gap;
  const fuMin = fuFloor(ch);
  const common = {
    mode,
    w,
    h,
    cw,
    ch,
    pad,
    gap,
    tabY: p.tabY,
    bottom: h - pad,
    fd: Math.max(FD_MIN, Math.round(ch * 0.14)),
    fu: Math.max(fuMin, Math.round(ch * 0.36)),
    fdMin: FD_MIN,
    fuMin,
  };
  if (mode === 'top') {
    const x0 = Math.round((w - grid) / 2);
    const anchor = x0 + grid - (cw + (DEALS - 1) * p.ss);
    return {
      ...common,
      col: Array.from({ length: COLS }, (_, c) => x0 + c * (cw + gap)),
      stock: Array.from({ length: DEALS }, (_, j) => ({ x: anchor + j * p.ss, y: pad })),
      found: Array.from({ length: PLACES }, (_, i) => ({ x: x0 + i * p.fs, y: pad })),
    };
  }
  const total = cw + p.lane + grid;
  const x0 = Math.round((w - total) / 2);
  const c0 = x0 + cw + p.lane;
  return {
    ...common,
    col: Array.from({ length: COLS }, (_, c) => c0 + c * (cw + gap)),
    stock: Array.from({ length: DEALS }, (_, j) => ({ x: x0, y: pad + j * p.ss })),
    found: Array.from({ length: PLACES }, (_, i) => ({ x: x0, y: p.fy + i * p.fs })),
  };
}

/** Both arrangements for a table of this size, for the tests and for `geometry`. */
export function arrangements(w: number, h: number): { top: Geo; side: Geo } {
  return { top: build('top', largest('top', w, h), w, h), side: build('side', largest('side', w, h), w, h) };
}

/**
 * The layout for a table of this size: the arrangement that gives the larger cards. A tie goes to the side column on a
 * table wider than it is tall (the columns get the full height) and to the top row on a table taller than it is wide.
 */
export function geometry(w: number, h: number): Geo {
  const a = arrangements(w, h);
  if (a.side.cw === a.top.cw) return w > h ? a.side : a.top;
  return a.side.cw > a.top.cw ? a.side : a.top;
}

/**
 * Vertical step between face-down and face-up cards of a column holding `nDown` + `nUp` cards, compressed so the last
 * card ends inside the table: face-down cards tighten first, then face-up ones.
 */
export function steps(g: Geo, nDown: number, nUp: number): { fd: number; fu: number } {
  const span = g.bottom - g.tabY - g.ch;
  const downSteps = nUp > 0 ? nDown : Math.max(0, nDown - 1);
  const upSteps = Math.max(0, nUp - 1);
  let fd = g.fd;
  let fu = g.fu;
  if (downSteps * fd + upSteps * fu <= span) return { fd, fu };
  if (downSteps > 0) fd = Math.max(g.fdMin, Math.min(fd, Math.floor((span - upSteps * fu) / downSteps)));
  if (downSteps * fd + upSteps * fu <= span) return { fd, fu };
  fd = Math.min(fd, g.fdMin);
  if (upSteps > 0) fu = Math.min(fu, Math.floor((span - downSteps * fd) / upSteps));
  // far past the floor (a very short table): the face-down cards give up more, so the face-up ones keep a strip
  if (upSteps > 0 && fu < 8 && downSteps > 0) {
    fd = clamp(Math.floor((span - upSteps * 8) / downSteps), 2, fd);
    fu = Math.min(g.fu, Math.floor((span - downSteps * fd) / upSteps));
  }
  return { fd, fu: Math.max(1, fu) };
}

/** Which slot a stock chunk sits in: chunk 0 is dealt first and sits at the front (slot 4), so nothing moves when it goes. */
export const slotOfChunk = (chunk: number): number => DEALS - 1 - chunk;

/** All cards the table shows for a board: the tableau, the finished runs and the piles of the stock still to deal. */
export function cardViews(b: Board, stockCards: readonly number[], g: Geo): CardView[] {
  const out: CardView[] = [];
  const put = (code: number, v: Omit<CardView, 'id' | 'rank' | 'suit'>): void => {
    out.push({ id: code, rank: rankOf(code), suit: suitOf(code), ...v });
  };
  for (let c = 0; c < COLS; c++) {
    const col = b.cols[c]!;
    const nd = b.down[c]!;
    const { fd, fu } = steps(g, nd, col.length - nd);
    let y = g.tabY;
    for (let i = 0; i < col.length; i++) {
      put(col[i]!, { x: g.col[c]!, y, z: 10 + i, up: i >= nd, pile: `t${c}`, idx: i });
      y += i < nd ? fd : fu;
    }
  }
  b.found.forEach((run, n) => {
    const at = g.found[n]!;
    // the run is listed King first, Ace last; the King ends on top
    run.forEach((code, k) => put(code, { x: at.x, y: at.y, z: 100 + n * (RUN + 1) + (RUN - k), up: true, pile: `f${n}`, idx: RUN - 1 - k, covered: k > 0 }));
  });
  for (let chunk = DEALS - b.stock; chunk < DEALS; chunk++) {
    const at = g.stock[slotOfChunk(chunk)]!;
    for (let i = 0; i < COLS; i++) {
      const code = stockCards[chunk * COLS + i];
      if (code === undefined) continue;
      put(code, { x: at.x, y: at.y, z: 300 + slotOfChunk(chunk) * COLS + i, up: false, pile: `s${chunk}`, idx: i, covered: i < COLS - 1 });
    }
  }
  return out;
}

/** The outlined places: ten columns (any card goes on an empty one), eight for the finished runs, and the stock's anchor. */
export function slotViews(b: Board, g: Geo, warnEmpty = false): SlotView[] {
  const out: SlotView[] = [];
  for (let c = 0; c < COLS; c++) out.push({ key: `t${c}`, x: g.col[c]!, y: g.tabY, kind: 'empty', warn: warnEmpty && b.cols[c]!.length === 0 });
  for (let i = 0; i < PLACES; i++) out.push({ key: `f${i}`, x: g.found[i]!.x, y: g.found[i]!.y, kind: 'foundation' });
  out.push({ key: 'stock', x: g.stock[0]!.x, y: g.stock[0]!.y, kind: 'empty' });
  return out;
}

/** Where the first card of a run of `run` cards dropped on column `col` would come to rest (the column compresses to take it). */
export function landing(b: Board, col: number, run: number, g: Geo): Pt {
  const len = b.cols[col]!.length;
  const nd = b.down[col]!;
  const { fd, fu } = steps(g, nd, len - nd + run);
  return { x: g.col[col]!, y: g.tabY + nd * fd + (len - nd) * fu };
}

/**
 * The legal destinations for the run that starts at cols[from][idx]: every column `canMove` allows, each a whole strip
 * from the top of the tableau to the bottom of the table (so dropping below a short column, or on an empty one, works).
 */
export function dropZones(b: Board, from: number, idx: number, g: Geo): DropZone[] {
  const run = b.cols[from]!.length - idx;
  const zones: DropZone[] = [];
  for (let j = 0; j < COLS; j++) {
    if (!canMove(b, from, idx, j)) continue;
    const at = landing(b, j, run, g);
    zones.push({ key: `t${j}`, x: g.col[j]! - g.gap / 2, y: g.tabY, w: g.cw + g.gap, h: g.h - g.tabY, lx: at.x, ly: at.y });
  }
  return zones;
}
