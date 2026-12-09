/** Small pure rules about taps, kept out of Game.svelte so they can be unit-tested. */
import type { Option } from '../../../../games/klondike/rules';

/**
 * The destinations a tapped card offers, in the order repeated taps cycle through them. The move Hint is showing for this
 * very card comes first, so tapping the highlighted card plays what the hint says and not the solver's other favourite.
 */
export function preferHint(opts: Option[], hintMove: number | null): Option[] {
  if (hintMove === null) return opts;
  const i = opts.findIndex((o) => o.move === hintMove);
  if (i <= 0) return opts;
  return [opts[i]!, ...opts.slice(0, i), ...opts.slice(i + 1)];
}

/** A card whose face turned up this recently is ignored by taps: the second tap of a double tap meant the card above it. */
export const FRESH_FACE_MS = 300;

/** Cards that went from face down to face up between two states (the cards a move uncovered). */
export function flippedCards(prevDown: readonly number[], nextDown: readonly number[], nextTab: readonly (readonly number[])[]): number[] {
  const out: number[] = [];
  for (let c = 0; c < nextDown.length; c++) {
    for (let i = nextDown[c]!; i < (prevDown[c] ?? 0); i++) {
      const card = nextTab[c]?.[i];
      if (card !== undefined) out.push(card);
    }
  }
  return out;
}

/** Is a tap at `now` on a card that turned up at `since` (undefined: never) to be ignored? */
export const tooFresh = (since: number | undefined, now: number): boolean => since !== undefined && now - since < FRESH_FACE_MS;

/** How many cards of the waste the player sees: the whole fan in Draw 3 (up to three), one card in Draw 1. */
export const wasteShown = (draw: number, wasteLen: number): number => Math.min(draw === 3 ? 3 : 1, wasteLen);

/**
 * Was the card under the top waste card hidden before the move that plays the top one? Draw 1 (a squared pile) and a Draw 3
 * fan that shows a single card hide it; a fan of two or three cards already shows it, so the short guard window will do.
 */
export const wasteNextUnseen = (draw: number, wasteLen: number): boolean => wasteShown(draw, wasteLen) <= 1;

/** A draw lands its cards one after another, this many ms apart: the top card of a Draw 3 flips after at most 2 steps. */
export const DRAW_STEP_MS = 28;

/* The guard against the second tap of a double tap is by place, and shared with Spider: see lib/cards/tapGuard.ts. */

/** How long after a stock draw a tap that would RECYCLE the waste is held back: it is the second tap of a double tap meant as one draw. */
export const RECYCLE_GUARD_MS = 350;

/**
 * Whether a stock tap at `now` is refused. A tap that DRAWS is never refused (three taps a second is how people flip through
 * Draw 3: each tap is applied at once and the cards of the draw before simply carry on to their places). Only a tap that
 * would turn the waste over right after a draw is held back, because the tap meant as the last draw must not recycle it
 * unseen. A draw after a recycle needs no guard at all.
 */
export const stockTapRefused = (stockLeft: number, lastDrawAt: number, now: number, reduced: boolean): boolean => !reduced && stockLeft === 0 && now - lastDrawAt < RECYCLE_GUARD_MS;
