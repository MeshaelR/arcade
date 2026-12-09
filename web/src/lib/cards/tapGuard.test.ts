import { describe, expect, it } from 'vitest';
import { TAP_SPOT_MS, TAP_SPOT_PX, TAP_SPOT_UNSEEN_MS, spotRadius, tapGuarded, tapSpot } from './tapGuard';

describe('tap guard by place', () => {
  const at = { x: 100, y: 200 };
  it('ignores a tap in the same place inside the window, and nothing else', () => {
    const s = tapSpot(at, 1000, false);
    expect(tapGuarded(s, at, 1000 + TAP_SPOT_MS - 1)).toBe(true);
    expect(tapGuarded(s, { x: 100 + TAP_SPOT_PX - 1, y: 200 }, 1100)).toBe(true);
    expect(tapGuarded(s, at, 1000 + TAP_SPOT_MS)).toBe(false);
    expect(tapGuarded(s, { x: 100, y: 200 + TAP_SPOT_PX + 1 }, 1100)).toBe(false); // another card of the pile, a fan step away
    expect(tapGuarded(s, { x: 100, y: 235 }, 1050)).toBe(false);
  });
  it('holds longer when the card under the finger had not been seen', () => {
    const s = tapSpot(at, 1000, true);
    expect(tapGuarded(s, at, 1000 + TAP_SPOT_MS + 50)).toBe(true);
    expect(tapGuarded(s, at, 1000 + TAP_SPOT_UNSEEN_MS - 1)).toBe(true);
    expect(tapGuarded(s, at, 1000 + TAP_SPOT_UNSEEN_MS)).toBe(false);
    expect(TAP_SPOT_UNSEEN_MS).toBeGreaterThan(TAP_SPOT_MS);
  });
  it('never guards a key press or an empty memory', () => {
    expect(tapGuarded(tapSpot(at, 1000, true), undefined, 1001)).toBe(false);
    expect(tapGuarded(null, at, 1001)).toBe(false);
  });
  it('shrinks the place to 80% of a tight fan step, never above 16 px', () => {
    expect(spotRadius()).toBe(TAP_SPOT_PX);
    expect(spotRadius(40)).toBe(TAP_SPOT_PX);
    expect(spotRadius(10)).toBe(8);
    expect(spotRadius(3)).toBe(8); // never smaller than a double tap's own spread
    const s = tapSpot(at, 1000, false, 10);
    expect(tapGuarded(s, { x: 100, y: 207 }, 1100)).toBe(true);
    expect(tapGuarded(s, { x: 100, y: 209 }, 1100)).toBe(false); // the next card of a 10 px fan
  });
});
