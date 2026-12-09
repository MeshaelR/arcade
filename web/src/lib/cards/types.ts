/** Shapes the games hand to <CardTable>. Pure data, no DOM. See CardTable.svelte for the behaviour. */

export type Hl = 'src' | 'dst' | 'cursor';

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
  /** Milliseconds before this card starts its NEXT move (and flip). Staggers a deal. Not sticky: send it per render. */
  delay?: number;
  hl?: Hl;
  /**
   * Entirely under another card of a stacked pile (stock, waste, foundation): it draws no shadow of its own, so a pile of
   * eighteen cards does not stack eighteen shadows into one black edge. Not needed for a fanned column.
   */
  covered?: boolean;
}

export type SlotKind = 'empty' | 'foundation' | 'stock';

export interface SlotView {
  key: string;
  x: number;
  y: number;
  kind: SlotKind;
  /** foundation: which suit's symbol to show in the empty place. */
  suit?: number;
  /** empty / foundation: faint text in the place (a "K"). stock: a count badge floating over the pile. */
  label?: string;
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
