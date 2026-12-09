/**
 * Pure layout maths for the Spider table: where every card sits for a given table size, and where a dragged run may
 * land. No DOM. Ten columns, eight places for finished runs, and the stock as up to five piles (one per deal left).
 * Two arrangements are computed and `geometry` takes the one that gives the larger card:
 *   top   one row above the tableau, the finished runs at the left and the stock at the right (a portrait phone, a tablet)
 *   side  the stock and the finished runs in a column of their own at the left, the stock at its bottom corner as in
 *         Windows Spider, and the ten columns beside it using the full height (a desktop window, a phone on its side)
 * The card size and every fan step come from the shared engine geometry (lib/cards/geometry.ts): the card is the largest
 * for which a reference column of five face-down and sixteen face-up cards fits with its face-up step at indexBand, so a
 * strip always shows rank AND suit; a column that grows compresses its fan below that comfortable step by fanSteps. Where
 * the table is roomier than that, the fan opens up (fuOpen) so each card of a run is a bigger target.
 */
import { MAX_CW, cardHeight, fanSteps, fitCard, indexBand, isSideways, openFuStep } from '../../lib/cards/geometry';
import type { CardView, DropZone, SlotView } from '../../lib/cards/types';
import { COLS, DEALS, RUN, canMove, rankOf, suitOf, topRunLen } from '../../../../games/spider/rules';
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
  /** The eight places finished runs go to, in the order they are filled. In the top row they sit side by side, in the side column they fan downward. */
  found: Pt[];
  /** Whether every place is drawn (they do not overlap), or only the next free one. */
  allPlaces: boolean;
  /** The face-up step a column opens up to when the table has room (engine `fanSteps` fuComfort). */
  fuOpen: number;
}

/** The column the card size is chosen for: five face down, a whole king-to-ace run and three more face up. */
export const REF_DOWN = 5;
export const REF_UP = RUN + 3;
/** Places for finished runs: eight, one per run of the two decks. */
export const PLACES = 8;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function margins(w: number): { pad: number; gap: number } {
  return { pad: clamp(Math.round(w * 0.012), 4, 12), gap: clamp(Math.round(w * 0.012), 3, 14) };
}
/** Space between a card row and the cards under it (top arrangement). */
const rowGapOf = (ch: number): number => clamp(Math.round(ch * 0.08), 6, 14);
/** Width between the side column and the tableau. */
const laneOf = (cw: number, gap: number): number => Math.max(gap * 2, Math.round(cw * 0.14));
/** How far the five stock piles of the side column are offset from each other, so they read as one squared stack. */
const stackOffset = (cw: number): number => Math.max(2, Math.round(cw * 0.035));

function topCard(w: number, h: number): number {
  const { pad, gap } = margins(w);
  return fitCard({
    maxCw: MAX_CW,
    widthCw: Math.floor((w - 2 * pad - (COLS - 1) * gap) / COLS),
    availH: h,
    refDown: REF_DOWN,
    refUp: REF_UP,
    extraH: (ch) => 2 * pad + ch + rowGapOf(ch),
  });
}

function sideCard(w: number, h: number): number {
  const { pad, gap } = margins(w);
  let widthCw = Math.floor((w - 2 * pad - (COLS - 1) * gap) / (COLS + 1));
  while (widthCw > 1 && (COLS + 1) * widthCw + laneOf(widthCw, gap) + (COLS - 1) * gap + 2 * pad > w) widthCw--;
  return fitCard({ maxCw: MAX_CW, widthCw, availH: h, refDown: REF_DOWN, refUp: REF_UP, extraH: 2 * pad });
}

/** The face-up step the fan opens up to on a roomy table: the engine's, for this game's reference column. */
const openStep = (cw: number, ch: number, span: number): number => openFuStep({ cw, ch, span, refDown: REF_DOWN, refUp: REF_UP });

function build(mode: 'top' | 'side', cw: number, w: number, h: number): Geo {
  const { pad, gap } = margins(w);
  const ch = cardHeight(cw);
  const grid = COLS * cw + (COLS - 1) * gap;
  if (mode === 'top') {
    const rg = rowGapOf(ch);
    const tabY = pad + ch + rg;
    const x0 = Math.round((w - grid) / 2);
    const ss = Math.max(6, Math.round(cw * 0.26));
    const anchor = x0 + grid - (cw + (DEALS - 1) * ss);
    const stockW = cw + (DEALS - 1) * ss;
    const fs = Math.max(8, Math.min(cw + gap, Math.floor((grid - stockW - Math.max(gap, Math.round(cw * 0.3)) - cw) / (PLACES - 1))));
    return {
      mode,
      w,
      h,
      cw,
      ch,
      pad,
      gap,
      col: Array.from({ length: COLS }, (_, c) => x0 + c * (cw + gap)),
      tabY,
      bottom: h - pad,
      stock: Array.from({ length: DEALS }, (_, j) => ({ x: anchor + j * ss, y: pad })),
      found: Array.from({ length: PLACES }, (_, i) => ({ x: x0 + i * fs, y: pad })),
      allPlaces: fs >= cw,
      fuOpen: openStep(cw, ch, h - pad - tabY),
    };
  }
  const lane = laneOf(cw, gap);
  const total = cw + lane + grid;
  const x0 = Math.round((w - total) / 2);
  const o = stackOffset(cw);
  const yStock = h - pad - ch;
  // the finished runs fan downward from the top of the column, down to just above the stock
  const free = yStock - 4 * o - gap - pad;
  const fs = clamp(Math.floor((free - ch) / (PLACES - 1)), 8, Math.round(ch * 0.5));
  return {
    mode,
    w,
    h,
    cw,
    ch,
    pad,
    gap,
    col: Array.from({ length: COLS }, (_, c) => x0 + cw + lane + c * (cw + gap)),
    tabY: pad,
    bottom: h - pad,
    stock: Array.from({ length: DEALS }, (_, j) => ({ x: x0 + j * o, y: yStock - j * o })),
    found: Array.from({ length: PLACES }, (_, i) => ({ x: x0, y: pad + i * fs })),
    allPlaces: false,
    fuOpen: openStep(cw, ch, h - 2 * pad),
  };
}

/** Both arrangements for a table of this size, for the tests and for `geometry`. */
export function arrangements(w: number, h: number): { top: Geo; side: Geo } {
  return { top: build('top', topCard(w, h), w, h), side: build('side', sideCard(w, h), w, h) };
}

/**
 * The layout for a table of this size: the arrangement that gives the larger cards. A tie goes to the side column on a
 * table wider than it is tall (the columns get the full height) and to the top row on a table taller than it is wide.
 * `inset` is the bottom safe-area inset, which only a phone on its side (a short, wide table) gives up.
 */
export function geometry(w: number, h: number, inset = 0, shortWindow = true): Geo {
  // a phone on its side: the table runs down to the home indicator, and no card or place may sit under it
  const a = arrangements(w, isSideways(w, h, shortWindow) ? h - Math.max(0, inset) : h);
  if (a.side.cw === a.top.cw) return w > h ? a.side : a.top;
  return a.side.cw > a.top.cw ? a.side : a.top;
}

/**
 * Vertical step between face-down and face-up cards of a column holding `nDown` + `nUp` cards, compressed so the last
 * card ends inside the table: the engine's fanSteps, with this table's roomier comfortable step.
 */
export function steps(g: Geo, nDown: number, nUp: number): { fd: number; fu: number } {
  const span = g.bottom - g.tabY;
  const r = fanSteps({ ch: g.ch, cw: g.cw, nDown, nUp, span, fuComfort: g.fuOpen });
  // the engine stops at its floors and lets the column overflow; a column that long (twenty-odd cards on a short table) is
  // squeezed on, because a card must never leave the table
  const downSteps = nUp > 0 ? nDown : Math.max(0, nDown - 1);
  const upSteps = Math.max(0, nUp - 1);
  const room = span - g.ch;
  if (downSteps * r.fd + upSteps * r.fu <= room) return r;
  let { fd, fu } = r;
  if (upSteps > 0) fu = Math.max(2, Math.min(fu, Math.floor((room - downSteps * fd) / upSteps)));
  if (downSteps * fd + upSteps * fu > room && downSteps > 0) fd = Math.max(1, Math.min(fd, Math.floor((room - upSteps * fu) / downSteps)));
  if (downSteps * fd + upSteps * fu > room && upSteps > 0) fu = Math.max(1, Math.floor((room - downSteps * fd) / upSteps));
  return { fd, fu };
}

/** A face-up step is not squeezed below this share of the index band while another card of the column can give way instead. */
export const SQUEEZE_FRAC = 0.7;
/** ... and the dimmed cards (nobody can pick them up) may be squeezed down to this share before the movable run has to give way too. */
export const DIM_FRAC = 0.4;

export interface ColSteps {
  /** Below a face-down card. */
  fd: number;
  /** Below a face-up card that is NOT part of the movable run (dimmed: it cannot be picked up, so it only has to be recognised). */
  dim: number;
  /** Below a card of the movable run (the cards a finger goes for): these keep the full index band as long as they can. */
  run: number;
}

/**
 * The steps of a column of nDown face-down and nUp face-up cards whose last `run` face-up cards are the movable run. While the
 * even squeeze (`steps`) still shows every index whole, all face-up steps are the same. Once it would cut into the band, the
 * dimmed cards above the run give way first and the run keeps its whole band: the dimmed ones down to DIM_FRAC of the band
 * (SQUEEZE_FRAC where the column allows), and only then does the run's step shrink as well, never below SQUEEZE_FRAC.
 * When nothing of the kind fits, the even squeeze stands.
 */
export function colSteps(g: Geo, nDown: number, nUp: number, run: number): ColSteps {
  const even = steps(g, nDown, nUp);
  const same: ColSteps = { fd: even.fd, dim: even.fu, run: even.fu };
  const band = indexBand(g.cw);
  if (even.fu >= band || nUp < 2) return same;
  const runSteps = Math.max(0, Math.min(run, nUp) - 1);
  const dimSteps = nUp - 1 - runSteps;
  if (dimSteps <= 0) return same;
  const left = g.bottom - g.tabY - g.ch - nDown * even.fd;
  const comfy = Math.max(1, Math.ceil(band * SQUEEZE_FRAC));
  const least = Math.max(1, Math.ceil(band * DIM_FRAC));
  if (even.fu < least) return same;
  // 1. the run keeps its band; the dimmed cards take what is left
  const dim = Math.floor((left - runSteps * band) / dimSteps);
  if (dim >= least) return { fd: even.fd, dim: Math.min(dim, band), run: band };
  // 2. the dimmed cards at their least; the run takes the rest, not below SQUEEZE_FRAC
  const spare = left - dimSteps * least;
  const runStep = runSteps > 0 ? Math.min(band, Math.floor(spare / runSteps)) : band;
  if (spare >= runSteps * comfy && runStep > even.fu) return { fd: even.fd, dim: least, run: runStep };
  return same;
}

/** The y of every card of a column (`col` codes, the first `nDown` face down): the dimmed cards above the movable run take the smaller step. */
export function columnYs(g: Geo, col: readonly number[], nDown: number): number[] {
  const nUp = col.length - nDown;
  const run = topRunLen(col, nDown);
  const s = colSteps(g, nDown, nUp, run);
  const runFrom = col.length - run;
  const ys: number[] = [];
  let y = g.tabY;
  for (let i = 0; i < col.length; i++) {
    ys.push(y);
    y += i < nDown ? s.fd : i < runFrom ? s.dim : s.run;
  }
  return ys;
}

/** Which slot a stock chunk sits in: chunk 0 is dealt first and sits at the front (slot 4), so nothing moves when it goes. */
export const slotOfChunk = (chunk: number): number => DEALS - 1 - chunk;

/** Where the stock's own place (its outline, its count badge) is: on the pile the next deal takes, or on the anchor when none is left. */
export const stockPlace = (b: Pick<Board, 'stock'>, g: Geo): Pt => g.stock[b.stock > 0 ? b.stock - 1 : 0]!;

/**
 * All cards the table shows for a board: the tableau, the finished runs and the piles of the stock still to deal. A face-up
 * card that is not part of its column's movable run (`topRunLen`) is `dim`, and so is a face-down one, which only sets the cursor.
 */
export function cardViews(b: Board, stockCards: readonly number[], g: Geo): CardView[] {
  const out: CardView[] = [];
  const put = (code: number, v: Omit<CardView, 'id' | 'rank' | 'suit'>): void => {
    out.push({ id: code, rank: rankOf(code), suit: suitOf(code), ...v });
  };
  for (let c = 0; c < COLS; c++) {
    const col = b.cols[c]!;
    const nd = b.down[c]!;
    const movableFrom = col.length - topRunLen(col, nd);
    const ys = columnYs(g, col, nd);
    for (let i = 0; i < col.length; i++) put(col[i]!, { x: g.col[c]!, y: ys[i]!, z: 10 + i, up: i >= nd, pile: `t${c}`, idx: i, dim: i < movableFrom });
  }
  b.found.forEach((run, n) => {
    const at = g.found[n]!;
    // the run is listed King first, Ace last; the King ends on top
    run.forEach((code, k) => put(code, { x: at.x, y: at.y, z: 100 + n * (RUN + 1) + (RUN - k), up: true, pile: `f${n}`, idx: RUN - 1 - k, covered: k > 0, ...(k === 0 ? { stays: true } : {}) }));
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

/**
 * The outlined places: ten columns (any card goes on an empty one), the places for the finished runs (all eight where they
 * sit apart, otherwise only the next free one), and the stock, which carries the number of deals left.
 */
export function slotViews(b: Board, g: Geo, warnEmpty = false): SlotView[] {
  const out: SlotView[] = [];
  for (let c = 0; c < COLS; c++) out.push({ key: `t${c}`, x: g.col[c]!, y: g.tabY, kind: 'empty', warn: warnEmpty && b.cols[c]!.length === 0 });
  for (let i = 0; i < PLACES; i++) {
    if (!g.allPlaces && i !== b.found.length) continue;
    out.push({ key: `f${i}`, x: g.found[i]!.x, y: g.found[i]!.y, kind: 'foundation' });
  }
  const at = stockPlace(b, g);
  out.push({ key: 'stock', x: at.x, y: at.y, kind: 'stock', recycle: false, ...(b.stock > 0 ? { badge: String(b.stock) } : {}) });
  return out;
}

/**
 * Where the first card of a run of `run` cards dropped on column `col` would come to rest (the column compresses to take it).
 * With the moved cards themselves (`moved`) the column is laid out exactly as it will be after the drop; without them the
 * run is taken to be one movable run of its own.
 */
export function landing(b: Board, col: number, run: number, g: Geo, moved?: readonly number[]): Pt {
  const cards = b.cols[col]!;
  const len = cards.length;
  const nd = b.down[col]!;
  if (moved) return { x: g.col[col]!, y: columnYs(g, [...cards, ...moved], nd)[len]! };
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
    const at = landing(b, j, run, g, b.cols[from]!.slice(idx));
    zones.push({ key: `t${j}`, x: g.col[j]! - g.gap / 2, y: g.tabY, w: g.cw + g.gap, h: g.h - g.tabY, lx: at.x, ly: at.y });
  }
  return zones;
}
