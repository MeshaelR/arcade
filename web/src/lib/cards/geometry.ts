/** Pure helpers of the card table: drop-zone choice, card sizes, names. No DOM, so they are unit-tested. */
import type { DropZone, Rect } from './types';

/** Card height over width (a poker card is 63 x 88 mm; 1.4 reads better on a phone). */
export const CARD_RATIO = 1.4;
/** A resting card glides for this long (ms). The CSS in CardTable.svelte uses the same number. */
export const FLIGHT_MS = 200;
export const FLIP_MS = 180;

export function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Which legal zone a dragged card lands on: the one its rectangle overlaps most, not the one the finger is in. A zone
 * needs at least `minFrac` of the card's area to count, so a card dropped in the middle of nowhere goes home. Equal
 * overlaps go to the zone whose landing spot is nearest the card.
 */
export function pickZone(zones: readonly DropZone[], card: Rect, minFrac = 0.1): DropZone | null {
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
  return best;
}

/** Pixels a press must travel before it is a drag: a finger wobbles more than a mouse. */
export const dragThreshold = (pointerType: string): number => (pointerType === 'mouse' ? 4 : 6);

/** What the card face draws, by card width: the corner index and body change at these sizes. */
export type FaceSize = 'tiny' | 'mid' | 'full';
export const faceSize = (cw: number): FaceSize => (cw < 44 ? 'tiny' : cw < 64 ? 'mid' : 'full');

export const RANK_LABEL = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
const RANK_NAME = ['Ace', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King'];
export const SUIT_NAME = ['spades', 'hearts', 'clubs', 'diamonds'] as const;
export const cardName = (rank: number, suit: number): string => `${RANK_NAME[rank]} of ${SUIT_NAME[suit]}`;
