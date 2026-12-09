/**
 * The guard against the second tap of a double tap, shared by the card games. A double tap lands twice in ONE place: the
 * first tap plays a card, and the second would play whatever the move uncovered under the finger. So the guard is about the
 * place: a pointer tap is ignored only when it lands within a small radius of the tap that played the move, soon after.
 * A tap anywhere else (another card of the same pile, a fan step away) plays at once. Keyboard presses carry no place and
 * are never guarded.
 */

/** How close (client px) a second tap must be to the first to count as the same place. */
export const TAP_SPOT_PX = 16;
/** ... but never more than this share of the pile's face-up fan step: on a tightly fanned pile the next card is closer than 16 px. */
export const TAP_SPOT_STEP_FRAC = 0.8;
/** ... and never less than this: two touches of one double tap land a few px apart, however tight the fan. */
export const TAP_SPOT_MIN_PX = 8;
/** How long the spot stays guarded when the card now under it was already on show before the move. */
export const TAP_SPOT_MS = 300;
/** ... and when it was not (a card turned face up, the next waste card): an unhurried double tap has not seen it yet. */
export const TAP_SPOT_UNSEEN_MS = 450;

export interface TapAt {
  x: number;
  y: number;
}

/** Where a tap played a move, when, and for how long that place is guarded. */
export interface TapSpot extends TapAt {
  at: number;
  ms: number;
  /** The radius of the place, client px. */
  px: number;
}

/** The radius of a guarded place: TAP_SPOT_PX, or less on a pile whose face-up cards fan by `step` px (undefined: no fan to measure). */
export const spotRadius = (step?: number): number => (step !== undefined && step > 0 ? Math.max(TAP_SPOT_MIN_PX, Math.min(TAP_SPOT_PX, TAP_SPOT_STEP_FRAC * step)) : TAP_SPOT_PX);

/**
 * The guard a played pointer tap leaves behind; `unseen`: the card under the finger now was not visible before the move;
 * `step`: the face-up fan step of the pile that was tapped.
 */
export const tapSpot = (at: TapAt, now: number, unseen: boolean, step?: number): TapSpot => ({ x: at.x, y: at.y, at: now, ms: unseen ? TAP_SPOT_UNSEEN_MS : TAP_SPOT_MS, px: spotRadius(step) });

/** Is a pointer tap at `at` (undefined: a key press) the tail of the tap that left `spot`? */
export const tapGuarded = (spot: TapSpot | null, at: TapAt | undefined, now: number): boolean =>
  spot !== null && at !== undefined && now - spot.at < spot.ms && Math.hypot(at.x - spot.x, at.y - spot.y) <= spot.px;
