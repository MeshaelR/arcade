/** Pure helpers of the card table: drop-zone choice, card sizes, names. No DOM, so they are unit-tested. */
import type { DropZone, Rect } from './types';

/** Card height over width (a poker card is 63 x 88 mm; 1.4 reads better on a phone). */
export const CARD_RATIO = 1.4;
/**
 * How long a card glides (ms) and how long a flip takes. The ONE source: CardTable writes them into its CSS (--fly, --flip)
 * and its own timers, and a game that needs to wait reads them here (or awaits the table's settled()). A card may carry its
 * own `dur` for the next glide.
 */
export const FLIGHT_MS = 200;
export const FLIP_MS = 180;

export function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Which legal zone a dragged card lands on: the one its rectangle overlaps most, not the one the finger is in. A zone
 * needs at least `minFrac` of the card's area to count (about 30%), so a card dropped in the middle of nowhere goes home.
 * `home` is the first card's own resting place: it competes. A release that overlaps home as much as, or more than, the
 * best zone is a change of mind and returns null (the card goes home); that is what keeps a sloppy 9 px slide from
 * dropping the card on the neighbouring column. Equal overlaps go to the zone whose landing spot is nearest the card.
 */
export const DROP_MIN_FRAC = 0.3;
export function pickZone(zones: readonly DropZone[], card: Rect, minFrac = DROP_MIN_FRAC, home?: Rect): DropZone | null {
  const need = card.w * card.h * minFrac;
  let best: DropZone | null = null;
  let bestArea = 0;
  let bestDist = Infinity;
  for (const z of zones) {
    const a = overlapArea(card, z);
    if (a < need || a <= 0) continue;
    const d = Math.hypot(card.x - z.lx, card.y - z.ly);
    if (a > bestArea + 1e-6 || (Math.abs(a - bestArea) <= 1e-6 && d < bestDist)) {
      best = z;
      bestArea = a;
      bestDist = d;
    }
  }
  if (best && home && overlapArea(card, home) >= bestArea) return null;
  return best;
}

// ---- tap or drag ---------------------------------------------------------------------------------------------------
/** Pixels a press on a card must travel before the card lifts and follows the finger: a finger wobbles more than a mouse. */
export const dragThreshold = (pointerType: string): number => (pointerType === 'mouse' ? 4 : 10);
/** A press on something that cannot be lifted (stock, face-down card, empty place) is a tap however far the finger
 * travels, as long as it is released within this many px of the pressed target. */
export const TARGET_SLOP = 8;
/** A lifted card whose whole gesture stayed within this many px of where it began ... */
export const TAP_SLOP = 14;
/** ... and lasted less than this many ms is a tap, not a drop. */
export const TAP_MS = 350;

/** The whole gesture of a lifted card: is it a tap that happened to lift the card? `maxDist` is the farthest the pointer got from where it began. */
export const isTapGesture = (maxDist: number, ms: number): boolean => maxDist <= TAP_SLOP && ms < TAP_MS;

/** Is the point (px, py) inside `r` grown by `slop` on every side? */
export const insideWithSlop = (px: number, py: number, r: Rect, slop = TARGET_SLOP): boolean =>
  px >= r.x - slop && px < r.x + r.w + slop && py >= r.y - slop && py < r.y + r.h + slop;

// ---- sizes ---------------------------------------------------------------------------------------------------------
/** The widest a card ever gets, however big the window. */
export const MAX_CW = 150;
/** A table shorter than this (and wider than high) is a phone on its side: the games use their side arrangement. */
export const SHORT_TABLE = 480;
/** A table this short is always arranged for a phone on its side, whatever device it is on: nothing else fits a card worth reading. */
export const TINY_TABLE = 380;
/**
 * Is this table a phone on its side? It is short and wider than high, AND the window is a short landscape one (`shortWindow`:
 * the shell's own media query, which a phone turned sideways meets and a laptop's browser window does not). So a mouse-driven
 * window does not flip its whole arrangement because a bookmarks bar took 25 px; only a really tiny table (under TINY_TABLE) does.
 * The default is the table's size alone, for callers that have no window to ask.
 */
export const isSideways = (w: number, h: number, shortWindow = true): boolean => w > h && (h < TINY_TABLE || (h < SHORT_TABLE && shortWindow));
/** The window of a phone on its side: the same media query as the shell's rail and header (GameShell, both games). */
export const SHORT_WINDOW_QUERY = '(orientation: landscape) and (max-height: 480px) and (min-aspect-ratio: 3/2)';
export const shortWindow = (): boolean => typeof matchMedia === 'function' && matchMedia(SHORT_WINDOW_QUERY).matches;
/** The narrowest the games go. */
export const MIN_CW = 24;
export const cardHeight = (cw: number): number => Math.round(cw * CARD_RATIO);

const clampN = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/**
 * Height in px of the index band: the strip at the top of every card where the rank and, right beside it, the suit are
 * drawn, and where nothing else is. A face-up fan step of this size shows the index of the covered card completely.
 */
export const indexBand = (cw: number): number => clampN(Math.round(cw * 0.3), 15, 34);

/** Smallest a face-up step is ever squeezed to (the index is partly cut off below indexBand). */
export const FU_FLOOR = 10;
const fuComfort = (cw: number): number => Math.round(indexBand(cw) * 1.3);
/** The comfortable face-up step of a column: the default, or the game's roomier one. */
const faceUpComfort = (i: { cw: number; fuComfort?: number }): number => Math.max(fuComfort(i.cw), Math.floor(i.fuComfort ?? 0));
const fdComfort = (ch: number): number => Math.max(6, Math.round(ch * 0.1));
const fdLeast = (ch: number): number => Math.max(4, Math.round(ch * 0.05));

/** Number of fan steps of a column: every card but the last has a step under it. */
function stepCounts(nDown: number, nUp: number): { down: number; up: number } {
  return nUp > 0 ? { down: nDown, up: nUp - 1 } : { down: Math.max(0, nDown - 1), up: 0 };
}

export interface FanInput {
  ch: number;
  cw: number;
  nDown: number;
  nUp: number;
  /** Distance from the top of the column to the bottom of the table. */
  span: number;
  /**
   * Optional: a roomier comfortable face-up step in px (a phone held upright, with half the felt empty, can open the fan up for
   * bigger tap targets). Ignored when it is not larger than the default round(1.3 * indexBand); the squeeze then runs from this
   * value down as usual. Both games pass openFuStep(...) here, so a column fans the same way in Klondike and in Spider.
   */
  fuComfort?: number;
}

/**
 * The vertical steps (fd below a face-down card, fu below a face-up one) of a column whose cards must fit in `span`.
 * Face-up comfortable = round(1.3 * indexBand), face-down comfortable = max(6, 10% of ch). Squeezed in four phases:
 *   1 face-down, from comfortable to halfway to its minimum   2 face-up, down to the index band
 *   3 face-down, on to its minimum (max(4, 5% of ch))          4 face-up, below the band to a hard floor of FU_FLOOR (10)
 * If even that does not fit the result is (minimum, floor) and the column overflows: size the card with fitCard so it fits.
 * Whole pixels, floor-rounded, so a column never ends one pixel past `span`.
 */
export function fanSteps(i: FanInput): { fd: number; fu: number } {
  const r = fanStepsRaw(i);
  // a step that no card has is reported at its comfortable value
  const n = stepCounts(i.nDown, i.nUp);
  return { fd: n.down === 0 ? fdComfort(i.ch) : r.fd, fu: n.up === 0 ? faceUpComfort(i) : r.fu };
}

function fanStepsRaw(i: FanInput): { fd: number; fu: number } {
  const band = indexBand(i.cw);
  const fuC = faceUpComfort(i);
  const fdC = fdComfort(i.ch);
  const fdMin = fdLeast(i.ch);
  const fdMid = Math.max(fdMin, Math.round((fdC + fdMin) / 2));
  const n = stepCounts(i.nDown, i.nUp);
  const room = i.span - i.ch;
  const used = (fd: number, fu: number): number => n.down * fd + n.up * fu;
  if (used(fdC, fuC) <= room) return { fd: fdC, fu: fuC };
  // each phase solves the squeezed step exactly for the other one held fixed
  const solveFd = (fu: number, lo: number, hi: number): number | null => {
    if (n.down === 0) return null;
    const v = Math.floor((room - n.up * fu) / n.down);
    return v >= lo ? Math.min(hi, v) : null;
  };
  const solveFu = (fd: number, lo: number, hi: number): number | null => {
    if (n.up === 0) return null;
    const v = Math.floor((room - n.down * fd) / n.up);
    return v >= lo ? Math.min(hi, v) : null;
  };
  let fd = solveFd(fuC, fdMid, fdC);
  if (fd !== null) return { fd, fu: fuC };
  const fuBand = Math.min(band, fuC);
  let fu = solveFu(fdMid, fuBand, fuC);
  if (fu !== null) return { fd: fdMid, fu };
  fd = solveFd(fuBand, fdMin, fdMid);
  if (fd !== null) return { fd, fu: fuBand };
  fu = solveFu(fdMin, FU_FLOOR, fuBand);
  if (fu !== null) return { fd: fdMin, fu };
  return { fd: fdMin, fu: FU_FLOOR };
}

/** The fan never opens beyond this share of the card's height. */
export const OPEN_FRAC = 0.5;

export interface OpenInput {
  cw: number;
  ch: number;
  /** Distance from the top of the tableau to the bottom of the table. */
  span: number;
  /** The game's reference column (the one fitCard sizes the card for). */
  refDown: number;
  refUp: number;
}

/**
 * The roomy face-up step of a table that has space to spare, for fanSteps' `fuComfort`: the step at which the reference column
 * (comfortable face-down steps, refUp face-up cards) just fills `span`, between the default comfortable step and OPEN_FRAC of a
 * card's height. A short table gets the default back; a tall one gets bigger targets for every card of a run. The ONE place
 * both games decide how far a fan opens.
 */
export function openFuStep(i: OpenInput): number {
  const base = faceUpComfort({ cw: i.cw });
  const room = Math.floor((i.span - i.ch - i.refDown * fdComfort(i.ch)) / Math.max(1, i.refUp - 1));
  return clampN(room, base, Math.max(base, Math.round(i.ch * OPEN_FRAC)));
}

export interface FitInput {
  /** Never wider than this. */
  maxCw: number;
  /** The widest the table's width allows. */
  widthCw: number;
  /** Height of the table. */
  availH: number;
  /** The reference column: how many face-down and face-up cards it holds. */
  refDown: number;
  refUp: number;
  /** Height used above the tableau (padding, the row of stock and foundations): a number, or a function of ch. */
  extraH: number | ((ch: number) => number);
  /** Smallest card to return when nothing fits (default MIN_CW). */
  minCw?: number;
  /**
   * The share of the index band a face-up step of the reference column is sized at (default 1: the whole band). The worst
   * column is rare, and the rank and suit sit in the upper 85% of the band, so a table may size its card for 0.85 and let the
   * fan squeeze a little further (fanSteps does) on the rare long column, instead of shrinking every card for it.
   */
  fuFrac?: number;
}

/** Height of the reference column of a card `cw` wide, at its tightest readable fan (index band up, face-down minimum). */
export function referenceHeight(cw: number, refDown: number, refUp: number, fuFrac = 1): number {
  const ch = cardHeight(cw);
  const n = stepCounts(refDown, refUp);
  return n.down * fdLeast(ch) + n.up * Math.max(FU_FLOOR, Math.round(indexBand(cw) * fuFrac)) + ch;
}

/**
 * The largest card width, not above maxCw or widthCw, for which a reference column of refDown face-down and refUp face-up
 * cards fits in availH with face-up step = indexBand and face-down step = its minimum, after `extraH` for whatever sits
 * above the tableau. ch = round(cw * 1.4).
 */
export function fitCard(i: FitInput): number {
  const min = i.minCw ?? MIN_CW;
  for (let cw = Math.floor(Math.min(i.maxCw, i.widthCw)); cw > min; cw--) {
    const ch = cardHeight(cw);
    const extra = typeof i.extraH === 'function' ? i.extraH(ch) : i.extraH;
    if (extra + referenceHeight(cw, i.refDown, i.refUp, i.fuFrac) <= i.availH) return cw;
  }
  return min;
}

/** Where the face is drawn full (pips and framed courts) rather than as a single big suit. */
export const FULL_FACE_CW = 64;
export type FaceSize = 'small' | 'full';
export const faceSize = (cw: number): FaceSize => (cw < FULL_FACE_CW ? 'small' : 'full');

export const RANK_LABEL = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
const RANK_NAME = ['Ace', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King'];
export const SUIT_NAME = ['spades', 'hearts', 'clubs', 'diamonds'] as const;
export const cardName = (rank: number, suit: number): string => `${RANK_NAME[rank]} of ${SUIT_NAME[suit]}`;
