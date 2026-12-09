/**
 * Pure layout maths for the Klondike table: where every card sits for a given table size, and where a dragged run may
 * land. No DOM. Two arrangements:
 *   classic  stock and waste top left, the four foundations top right, the seven columns below. Every window but one.
 *   side     a phone on its side (a SHORT table: under 480 px high and wider than high): stock above waste in a column at the
 *            left, the foundations at the right (one column of four when they fit, else two by two, never overlapping),
 *            the seven columns between them using the full height
 * Card size is not a free choice: fitCard picks the largest card for which the tallest realistic column (6 face down and a
 * king-to-ace run of 13) fits with every face-up step still showing its whole index. The steps of a column come from
 * fanSteps (with the engine's openFuStep as its comfortable face-up step: on a tall table the fan opens up, up to half the card height).
 * Everything is anchored to the TOP of the table.
 */
import { MAX_CW, MIN_CW, cardHeight, fanSteps, fitCard, indexBand, isSideways, openFuStep } from '../../lib/cards/geometry';
import { faceLayout } from '../../lib/cards/faceLayout';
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
  /** The face-up step a column opens up to while there is room (the reference column still fits at it). */
  fuOpen: number;
}

/** The reference column the card size is chosen for: 6 face down, then a king-to-ace run. */
export const REF_DOWN = 6;
export const REF_UP = 13;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const rowGapOf = (ch: number): number => clamp(Math.round(ch * 0.08), 6, 14);
const vGapOf = (ch: number): number => clamp(Math.round(ch * 0.06), 4, 10);

/**
 * The classic table sizes its card for a reference column whose strips show 85% of the index band: the whole rank and suit
 * (they sit in the upper 85%), and a card a good 10% bigger for every column that is not the worst one there can be.
 */
export const CLASSIC_FU_FRAC = 0.85;

/** The face-up step the fan opens up to on a roomy table: the engine's, for this game's reference column. */
const openStep = (cw: number, ch: number, span: number): number => openFuStep({ cw, ch, span, refDown: REF_DOWN, refUp: REF_UP });

/**
 * The sideways step of the three fanned waste cards (Draw 3): enough to show the index of the card under, the 10 being the
 * widest (rank and suit side by side), but never so much that the third card reaches the foundations two columns on.
 */
export function wasteStepX(cw: number, gap: number): number {
  const needed = Math.ceil(faceLayout(cw, 9).indexBox.w) + 1;
  const room = Math.floor((cw + 2 * gap - 2) / 2);
  return Math.max(Math.round(cw * 0.45), Math.min(needed, room));
}

function classic(w: number, h: number): Geo {
  const pad = clamp(Math.round(w * 0.012), 4, 12);
  const gap0 = clamp(Math.round(w * 0.012), 3, 14);
  const cw = fitCard({
    maxCw: MAX_CW,
    widthCw: Math.floor((w - 2 * pad - 6 * gap0) / 7),
    availH: h,
    refDown: REF_DOWN,
    refUp: REF_UP,
    extraH: (ch) => 2 * pad + ch + rowGapOf(ch),
    fuFrac: CLASSIC_FU_FRAC,
  });
  const ch = cardHeight(cw);
  // big cards on a wide window get roomier gutters
  const gap = Math.max(gap0, Math.min(clamp(Math.round(cw * 0.1), 3, 22), Math.floor((w - 2 * pad - 7 * cw) / 6)));
  const x0 = Math.round((w - (7 * cw + 6 * gap)) / 2);
  const col = Array.from({ length: COLS }, (_, c) => x0 + c * (cw + gap));
  const tabY = pad + ch + rowGapOf(ch);
  const bottom = h - pad;
  return {
    mode: 'classic',
    w,
    h,
    cw,
    ch,
    pad,
    gap,
    col,
    tabY,
    bottom,
    stock: { x: col[0]!, y: pad },
    waste: { x: col[1]!, y: pad },
    wasteStep: { x: wasteStepX(cw, gap), y: 0 },
    found: Array.from({ length: SUITS }, (_, s) => ({ x: col[3 + s]!, y: pad })),
    fuOpen: openStep(cw, ch, bottom - tabY),
  };
}

/** `inset` is the bottom safe-area inset: the home indicator of a phone on its side sits over the lowest edge of the table. */
function side(w: number, h: number, inset: number): Geo {
  const pad = clamp(Math.round(Math.min(w, h) * 0.02), 4, 10);
  const gap = clamp(Math.round(w * 0.007), 3, 8);
  const g2 = gap * 2;
  const avail = h - inset;
  const build = (fcols: 1 | 2): number => {
    const widthCw = Math.floor((w - 2 * pad - 2 * g2 - 6 * gap - (fcols - 1) * gap) / (8 + fcols));
    let cw = fitCard({ maxCw: MAX_CW, widthCw, availH: avail, refDown: REF_DOWN, refUp: REF_UP, extraH: 2 * pad });
    const fits = (c: number): boolean => {
      const ch = cardHeight(c);
      const left = pad + ch + vGapOf(ch) + ch + 2 * indexBand(c) + pad <= avail; // stock, then the waste with its draw-3 fan
      const right = fcols === 2 ? pad + 2 * ch + vGapOf(ch) + pad <= avail : pad + 4 * ch + 3 * vGapOf(ch) + pad <= avail;
      return left && right;
    };
    while (cw > MIN_CW && !fits(cw)) cw--;
    return cw;
  };
  const one = build(1);
  const two = build(2);
  const fcols: 1 | 2 = one >= two ? 1 : 2;
  const cw = fcols === 1 ? one : two;
  const ch = cardHeight(cw);
  const vg = vGapOf(ch);
  const total = (8 + fcols) * cw + 6 * gap + 2 * g2 + (fcols - 1) * gap;
  const x0 = Math.round((w - total) / 2);
  const col = Array.from({ length: COLS }, (_, c) => x0 + cw + g2 + c * (cw + gap));
  const rightX = col[6]! + cw + g2;
  const found = Array.from({ length: SUITS }, (_, s) =>
    fcols === 1 ? { x: rightX, y: pad + s * (ch + vg) } : { x: rightX + (s % 2) * (cw + gap), y: pad + Math.floor(s / 2) * (ch + vg) },
  );
  const bottom = avail - pad;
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
    bottom,
    stock: { x: x0, y: pad },
    waste: { x: x0, y: pad + ch + vg },
    wasteStep: { x: 0, y: indexBand(cw) },
    found,
    fuOpen: openStep(cw, ch, bottom - pad),
  };
}

/** The layout for a table of this size: the phone-on-its-side arrangement only for a short, wide table, else classic. */
export function geometry(w: number, h: number, inset = 0, shortWindow = true): Geo {
  return isSideways(w, h, shortWindow) ? side(w, h, Math.max(0, inset)) : classic(w, h);
}

/**
 * Vertical step below a face-down card (fd) and below a face-up card (fu) of a column of nDown face-down and nUp face-up
 * cards: fanSteps squeezes them to fit, the face-up step opens up while there is room, and as a last resort on a table
 * too small for any readable column they shrink below the usual floors so the last card still ends inside the table.
 */
export function steps(g: Geo, nDown: number, nUp: number): { fd: number; fu: number } {
  const span = g.bottom - g.tabY;
  const base = fanSteps({ ch: g.ch, cw: g.cw, nDown, nUp, span, fuComfort: g.fuOpen });
  let fd = base.fd;
  let fu = base.fu;
  const up = Math.max(0, nUp - 1);
  const down = nUp > 0 ? nDown : Math.max(0, nDown - 1);
  if (down * fd + up * fu + g.ch > span) {
    if (up > 0) fu = Math.max(3, Math.min(fu, Math.floor((span - g.ch - down * fd) / up)));
    if (down * fd + up * fu + g.ch > span && down > 0) fd = Math.max(2, Math.min(fd, Math.floor((span - g.ch - up * fu) / down)));
  }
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
      put(col[i]!, { x: g.col[c]!, y, z: 10 + i, up: i >= nd, pile: `t${c}`, idx: i, ...(i < nd ? { still: true } : {}) });
      y += i < nd ? fd : fu;
    }
  }
  for (let su = 0; su < SUITS; su++) {
    for (let r = 1; r <= s.found[su]!; r++) put(cardOf(su, r), { x: g.found[su]!.x, y: g.found[su]!.y, z: 100 + su * 20 + r, up: true, pile: `f${su}`, idx: r - 1, covered: r < s.found[su]!, ...(r === 13 ? { stays: true } : {}) });
  }
  s.stock.forEach((card, i) => put(card, { x: g.stock.x, y: g.stock.y, z: 10 + i, up: false, pile: 'stock', idx: i, covered: i < s.stock.length - 1 }));
  const n = s.waste.length;
  s.waste.forEach((card, i) => {
    const k = draw === 3 ? Math.max(0, i - (n - 3)) : 0; // 0,1,2 for the last three
    put(card, { x: g.waste.x + k * g.wasteStep.x, y: g.waste.y + k * g.wasteStep.y, z: 10 + i, up: true, pile: 'waste', idx: i, covered: i < n - (draw === 3 ? 3 : 1), ...(i < n - 1 ? { still: true } : {}) });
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
