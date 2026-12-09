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

/**
 * Stock taps are ignored while the cards of the previous draw are still flying (the stagger plus one flight): the second
 * tap of a double tap would otherwise draw again, or, on the last card, turn the whole waste over before it was seen.
 */
export const drawLockMs = (staggerMs: number, flightMs: number, reduced: boolean): number => (reduced ? 0 : staggerMs + flightMs);
