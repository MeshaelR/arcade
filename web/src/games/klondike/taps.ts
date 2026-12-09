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

/** After a tap played a card from a pile, another tap on that same pile this soon is the second tap of a double tap, aimed at the card the first one played. */
export const DOUBLE_TAP_MS = 300;

/** Where the last played tap took its card from ('t3', 'waste') and when. */
export interface TakenFrom {
  pile: string;
  at: number;
}

/**
 * Is a tap on `pile` at `now` the tail of a double tap on the card just played from it? The card under it (a column card that
 * was already face up, the next waste card) would otherwise be played too. Spider's rule, shared: it is about the PILE, not
 * the card, so a second tap that lands on a card the first move uncovered is ignored whatever that card is.
 */
export const doubleTapTail = (taken: TakenFrom | null, pile: string, now: number): boolean => taken !== null && taken.pile === pile && now - taken.at < DOUBLE_TAP_MS;

/** How long after a stock draw a tap that would RECYCLE the waste is held back: it is the second tap of a double tap meant as one draw. */
export const RECYCLE_GUARD_MS = 350;

/**
 * Whether a stock tap at `now` is refused. A tap that DRAWS is never refused (three taps a second is how people flip through
 * Draw 3: each tap is applied at once and the cards of the draw before simply carry on to their places). Only a tap that
 * would turn the waste over right after a draw is held back, because the tap meant as the last draw must not recycle it
 * unseen. A draw after a recycle needs no guard at all.
 */
export const stockTapRefused = (stockLeft: number, lastDrawAt: number, now: number, reduced: boolean): boolean => !reduced && stockLeft === 0 && now - lastDrawAt < RECYCLE_GUARD_MS;
