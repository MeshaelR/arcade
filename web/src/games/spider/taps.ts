/** Small pure rules about taps on the Spider table, kept out of Game.svelte so they can be unit-tested. */

/** A second tap in the column the last move took cards from, within this long, is the tail of a double tap. */
export const DOUBLE_TAP_MS = 300;
/** ... and when that move turned a face-down card up, the card under the finger had not been seen yet: an unhurried double tap is still one. */
export const DOUBLE_TAP_FLIPPED_MS = 450;

/** How long the source column ignores taps after a move; `flipped` says the move turned a face-down card of it up. */
export const doubleTapMs = (flipped: boolean): number => (flipped ? DOUBLE_TAP_FLIPPED_MS : DOUBLE_TAP_MS);
