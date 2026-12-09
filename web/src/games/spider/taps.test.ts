import { describe, expect, it } from 'vitest';
import { DOUBLE_TAP_FLIPPED_MS, DOUBLE_TAP_MS, doubleTapMs } from './taps';

describe('spider double-tap guard', () => {
  it('is longer when the move turned a face-down card up (the card under the finger has not been seen yet)', () => {
    expect(doubleTapMs(true)).toBe(DOUBLE_TAP_FLIPPED_MS);
    expect(doubleTapMs(false)).toBe(DOUBLE_TAP_MS);
    expect(DOUBLE_TAP_FLIPPED_MS).toBeGreaterThanOrEqual(400); // an unhurried double tap is 240-330 ms apart
    expect(DOUBLE_TAP_MS).toBeLessThan(DOUBLE_TAP_FLIPPED_MS);
  });
});
