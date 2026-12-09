/** Shapes the games hand to <CardTable>. Pure data, no DOM. See CardTable.svelte for the behaviour. */

/** src: the card Hint points at. dst: where it goes. cursor: the keyboard cursor. bad: a refused move (a red outline, whether or not motion is reduced). */
export type Hl = 'src' | 'dst' | 'cursor' | 'bad';

export interface CardView {
  /** Stable for the life of the game (a card keeps its id wherever it goes). Integers; the DOM is ordered by id. */
  id: number;
  /** 0 = ace .. 12 = king. */
  rank: number;
  /** 0 spades, 1 hearts, 2 clubs, 3 diamonds. */
  suit: number;
  up: boolean;
  /** Top-left corner of the card in table pixels. */
  x: number;
  y: number;
  /** Stacking order among resting cards. 0..999 (flights add 1000, a lifted card 5000). */
  z: number;
  /** Which pile it is in and where (test hooks, and the game's own bookkeeping). */
  pile: string;
  idx: number;
  /**
   * Milliseconds before this card starts its NEXT move (and flip). Staggers a deal. One-shot inside the table: it is applied
   * only to the transition of the render in which this card's position or face actually changes, and never stays on a
   * resting card, so a game may leave a stale value in its views without harm (a drag released later never waits).
   * Until its delay has elapsed the card keeps the z it had, then it flies above everything.
   */
  delay?: number;
  /** Milliseconds the NEXT glide of this card takes (default FLIGHT_MS): a long run, a deal from the far corner. One-shot like `delay`. */
  dur?: number;
  hl?: Hl;
  /**
   * Entirely under another card of a stacked pile (stock, waste, foundation): it draws no shadow of its own, so a pile of
   * eighteen cards does not stack eighteen shadows into one black edge. Not needed for a fanned column.
   */
  covered?: boolean;
  /**
   * A subtle dark veil on the face (no change of layout) and the default cursor: the card is face up but cannot be picked up
   * (Spider: part of a column that is not its movable run). Face-down cards may set it for the cursor alone.
   */
  dim?: boolean;
  /** The default cursor, nothing else: a card that does nothing when pressed (a face-down card of a column, a waste card under the top one). */
  still?: boolean;
  /** Stays on its pile when the table celebrates (the kings on the foundations): the result sheet opens over a finished table, not an empty one. */
  stays?: boolean;
}

export type SlotKind = 'empty' | 'foundation' | 'stock';

export interface SlotView {
  key: string;
  x: number;
  y: number;
  kind: SlotKind;
  /** foundation: which suit's symbol to show in the empty place. */
  suit?: number;
  /** empty / foundation: faint text in the place (a "K"). stock: a count badge floating over the pile (same as `badge`). */
  label?: string;
  /** A count badge floating over the place, on any kind of slot (a stock pile, a foundation). Wins over `label` on a stock. */
  badge?: string;
  /** stock only: draw the recycle arrow in the empty place (default true). Spider's stock never recycles: pass false. */
  recycle?: boolean;
  hl?: Hl;
  /** A red tint (the place refuses what was tried). */
  warn?: boolean;
}

/** A legal destination for the lifted cards. */
export interface DropZone {
  key: string;
  /** The generous hit area. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Where the FIRST lifted card would land (the landing outline is drawn there). */
  lx: number;
  ly: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
