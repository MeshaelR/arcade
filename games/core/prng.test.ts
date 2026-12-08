import { describe, expect, it } from 'vitest';
import { hashSeed, mulberry32, rng } from './prng';
import { dailySeed } from './daily';

describe('prng', () => {
  it('mulberry32 is deterministic and in [0,1)', () => {
    const a = mulberry32(12345);
    const b = mulberry32(12345);
    for (let i = 0; i < 1000; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('mulberry32 known values stay pinned (changing them breaks every daily)', () => {
    const r = mulberry32(1);
    expect([r(), r(), r()].map((x) => Math.floor(x * 1e6))).toEqual([627073, 2735, 527447]);
  });

  it('different seeds give different streams', () => {
    expect(mulberry32(1)()).not.toBe(mulberry32(2)());
  });

  it('hashSeed is a stable uint32', () => {
    expect(hashSeed('')).toBe(0x811c9dc5);
    expect(hashSeed('a')).toBe(0xe40c292c);
    expect(hashSeed('guess:2026-12-08')).toBe(hashSeed('guess:2026-12-08'));
    expect(hashSeed('guess:2026-12-08')).not.toBe(hashSeed('guess:2026-12-09'));
    const h = hashSeed('anything at all');
    expect(Number.isInteger(h) && h >= 0 && h <= 0xffffffff).toBe(true);
  });

  it('dailySeed hashes game and date together', () => {
    expect(dailySeed('guess', '2026-12-08')).toBe(hashSeed('guess:2026-12-08'));
    expect(dailySeed('guess', '2026-12-08')).not.toBe(dailySeed('sudoku', '2026-12-08'));
  });

  it('rng helpers: int range, pick, shuffle is a permutation and deterministic', () => {
    const r = rng(7);
    for (let i = 0; i < 500; i++) {
      const n = r.int(6);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(6);
    }
    expect(() => r.int(0)).toThrow();
    expect(() => r.pick([])).toThrow();
    const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const s1 = rng(99).shuffle(items);
    const s2 = rng(99).shuffle(items);
    expect(s1).toEqual(s2);
    expect([...s1].sort((a, b) => a - b)).toEqual(items);
    expect(items).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(items).toContain(rng(3).pick(items));
  });
});
