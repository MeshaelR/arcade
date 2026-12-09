import { describe, expect, it } from 'vitest';
import { CELEBRATE_MS, FALL_MS, LAUNCH_MS, fallFrames, unit } from './celebrate';
import { cardName, dragThreshold, faceSize, overlapArea, pickZone } from './geometry';
import { PIPS } from './pips';
import type { DropZone } from './types';

const zone = (key: string, x: number, y: number, w = 60, h = 400, lx = x, ly = y): DropZone => ({ key, x, y, w, h, lx, ly });
const card = (x: number, y: number) => ({ x, y, w: 60, h: 84 });

describe('pickZone', () => {
  const cols = [zone('a', 0, 100), zone('b', 70, 100), zone('c', 140, 100)];

  it('picks the zone the card overlaps most, not the one under the pointer', () => {
    // the card straddles a and b, mostly over b
    expect(pickZone(cols, card(40, 120))?.key).toBe('b');
    expect(pickZone(cols, card(20, 120))?.key).toBe('a');
  });

  it('needs a minimum overlap: a card dropped in the middle of nowhere goes home', () => {
    expect(pickZone(cols, card(300, 120))).toBeNull();
    expect(pickZone(cols, card(0, 0))).toBeNull(); // above every strip
    // a sliver is not enough, a bit more is
    expect(pickZone([zone('a', 0, 100)], card(57, 120))).toBeNull();
    expect(pickZone([zone('a', 0, 100)], card(40, 120))?.key).toBe('a');
  });

  it('reaches a column strip anywhere down its length', () => {
    expect(pickZone(cols, card(70, 380))?.key).toBe('b');
  });

  it('breaks an exact tie towards the nearer landing spot', () => {
    const z = [zone('far', 0, 100, 60, 400, 0, 400), zone('near', 60, 100, 60, 400, 60, 100)];
    expect(pickZone(z, card(30, 120))?.key).toBe('near');
  });

  it('works with a big foundation zone and a tall column zone at once', () => {
    const found = zone('f', 300, 0, 280, 120, 400, 6);
    const col = zone('t0', 0, 130, 70, 300, 0, 200);
    expect(pickZone([found, col], card(380, 10))?.key).toBe('f');
    expect(pickZone([found, col], card(5, 200))?.key).toBe('t0');
  });

  it('overlapArea is zero for rectangles that only touch', () => {
    expect(overlapArea({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 })).toBe(0);
    expect(overlapArea({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 })).toBe(25);
  });
});

describe('small helpers', () => {
  it('a mouse starts a drag sooner than a finger', () => {
    expect(dragThreshold('mouse')).toBe(4);
    expect(dragThreshold('touch')).toBe(6);
    expect(dragThreshold('pen')).toBe(6);
  });
  it('the face changes at 44 and 64 px', () => {
    expect([30, 43, 44, 63, 64, 120].map(faceSize)).toEqual(['tiny', 'tiny', 'mid', 'mid', 'full', 'full']);
  });
  it('names the cards the way they are said', () => {
    expect(cardName(11, 1)).toBe('Queen of hearts');
    expect(cardName(0, 0)).toBe('Ace of spades');
    expect(cardName(9, 3)).toBe('Ten of diamonds');
  });
  it('every rank has the pips it counts', () => {
    PIPS.forEach((p, i) => expect(p.length, `rank ${i + 1}`).toBe(i + 1));
    // a pip never leaves the card
    for (const p of PIPS.flat()) {
      expect(p.x).toBeGreaterThan(15);
      expect(p.x).toBeLessThan(85);
      expect(p.y).toBeGreaterThan(15);
      expect(p.y).toBeLessThan(125);
    }
  });
});

describe('the win (fallFrames)', () => {
  const input = { x0: 300, y0: 20, cw: 80, ch: 112, W: 1000, H: 600, seed: 7 };

  it('is deterministic', () => {
    expect(fallFrames(input)).toEqual(fallFrames({ ...input }));
    expect(unit(5, 1)).toBe(unit(5, 1));
    expect(fallFrames(input)).not.toEqual(fallFrames({ ...input, seed: 8 }));
  });

  it('starts where the card is, never drops below the bottom edge and leaves the table sideways', () => {
    for (let seed = 0; seed < 104; seed++) {
      for (const x0 of [10, 300, 900]) {
        const f = fallFrames({ ...input, x0, seed });
        expect(f[0]).toMatchObject({ offset: 0, x: x0, y: 20 });
        expect(f.at(-1)!.offset).toBe(1);
        for (const k of f) expect(k.y).toBeLessThanOrEqual(input.H - input.ch + 1e-6);
        const last = f.at(-1)!;
        expect(last.x > input.W || last.x < -input.cw, `seed ${seed} x0 ${x0} ends at ${last.x}`).toBe(true);
        // it does bounce: it reaches the floor
        expect(Math.max(...f.map((k) => k.y))).toBeGreaterThan(input.H - input.ch - 25);
      }
    }
  });

  it('takes about 2.4 s whatever the number of cards: the last launch plus one fall', () => {
    expect(LAUNCH_MS + FALL_MS).toBe(CELEBRATE_MS);
    expect(CELEBRATE_MS).toBeGreaterThan(2200);
    expect(CELEBRATE_MS).toBeLessThan(2600);
  });
});
