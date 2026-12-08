/** Card-table geometry: pure, so it can be tested without a browser. */

export interface Layout {
  /** Width of one column cell (cards sit inside it with a small gutter). */
  cell: number;
  cardW: number;
  cardH: number;
  /** Top offset of every card, per column. */
  ys: number[][];
  /** Smallest visible strip of a face-up card that is not the last in its column (px). */
  minStrip: number;
  /** Height the tallest column needs; always <= the table height. */
  tallest: number;
}

export const PAD = 3;
export const GUTTER = 3;
/** Preferred and absolute-minimum height of the tappable strip of a fanned face-up card. */
export const STRIP = 28;
export const STRIP_FLOOR = 16;

export function layout(width: number, height: number, cols: readonly (readonly number[])[], down: readonly number[]): Layout {
  const cell = (width - PAD * 2) / cols.length;
  const cardW = Math.max(20, Math.floor(cell - GUTTER));
  const cardH = Math.round(cardW * 1.42);
  const upNominal = Math.max(STRIP, Math.round(cardH * 0.5));
  const downNominal = Math.max(5, Math.round(cardH * 0.13));
  const ys: number[][] = [];
  let minStrip = Infinity;
  let tallest = 0;
  for (let c = 0; c < cols.length; c++) {
    const n = (cols[c] as readonly number[]).length;
    const d = Math.min(down[c] as number, n);
    const up = n - d;
    let upStep = upNominal;
    let downStep = downNominal;
    const room = height - 2 - cardH; // space for everything above the last card
    const need = () => d * downStep + Math.max(0, up - 1) * upStep;
    if (need() > room && up > 1) upStep = Math.max(STRIP_FLOOR, Math.floor((room - d * downStep) / (up - 1)));
    if (need() > room && d > 0) downStep = Math.max(3, Math.floor((room - Math.max(0, up - 1) * upStep) / d));
    if (need() > room && up > 1) upStep = Math.max(10, Math.floor((room - d * downStep) / (up - 1)));
    const col: number[] = [];
    let y = 1;
    for (let i = 0; i < n; i++) {
      col.push(y);
      y += i < d ? downStep : upStep;
    }
    ys.push(col);
    if (up > 1) minStrip = Math.min(minStrip, upStep);
    if (n > 0) tallest = Math.max(tallest, (col[n - 1] as number) + cardH);
  }
  return { cell, cardW, cardH, ys, minStrip: Number.isFinite(minStrip) ? minStrip : upNominal, tallest };
}

export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
export const RANK_NAMES = ['ace', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king'] as const;
/** Suit glyphs by suit index; the first N are used for an N-suit deal. */
export const GLYPHS = ['♠', '♥', '♣', '♦'] as const;
export const SUIT_NAMES = ['spades', 'hearts', 'clubs', 'diamonds'] as const;
