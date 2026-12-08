// Shared by sweep-*.test.ts: 1,000 seeds of one variant, every invariant the generator promises.
import { expect } from 'vitest';
import { hashSeed } from '../core/prng';
import { logicSolve, search, UNITS } from './engine';
import { buildPuzzle, fitsVariant, NEAR_MINIMAL } from './generate';

declare const performance: { now(): number };
declare const console: { log(...a: unknown[]): void };

// Half are the 5-digit seeds random play uses, half are 32-bit hashes like the daily seeds.
export const SWEEP_SEEDS = Array.from({ length: 1000 }, (_, i) => (i % 2 === 0 ? 10000 + ((i * 7919 + 13) % 90000) : hashSeed(`sudoku:2026-${i}`)));

export function sweep(variant: string): { ms: number[]; retries: number; givens: number } {
  const ms: number[] = [];
  let retries = 0;
  let givens = 0;
  for (const seed of SWEEP_SEEDS) {
    const t = performance.now();
    const p = buildPuzzle(seed, variant);
    ms.push(performance.now() - t);
    retries += p.retries;
    const g = [...p.givens].map(Number);
    const sol = [...p.solution].map(Number);
    // a real, valid solution that agrees with the givens
    for (const u of UNITS) expect(new Set(u.map((i) => sol[i])).size).toBe(9);
    for (let i = 0; i < 81; i++) {
      expect(sol[i]).toBeGreaterThanOrEqual(1);
      if (g[i] !== 0) expect(g[i]).toBe(sol[i]);
      // 180-degree symmetry of the clue pattern
      expect(g[i] !== 0).toBe(g[80 - i] !== 0);
    }
    // unique solution
    const r = search(g, 2);
    expect(r.count, `seed ${seed}`).toBe(1);
    expect([...r.solution!].join('')).toBe(p.solution);
    // graded as asked, with no fallback
    expect(p.fallback, `seed ${seed}`).toBe(false);
    expect(fitsVariant(g, variant), `seed ${seed}`).toBe(true);
    const n = g.filter(Boolean).length;
    givens += n;
    if (variant === 'easy') expect(logicSolve(g, 1).solved).toBe(true);
    if (variant === 'medium') {
      expect(logicSolve(g, 2).solved).toBe(true);
      expect(logicSolve(g, 1).solved).toBe(false);
    }
    if (variant === 'hard') {
      expect(logicSolve(g, 3).solved).toBe(true);
      expect(logicSolve(g, 2).solved).toBe(false);
    }
    if (variant === 'expert') expect(!logicSolve(g, 3).solved || n <= NEAR_MINIMAL).toBe(true);
  }
  ms.sort((a, b) => a - b);
  const mean = ms.reduce((a, b) => a + b, 0) / ms.length;
  console.log(
    `[sudoku ${variant}] 1000 seeds: mean ${mean.toFixed(1)} ms, p50 ${ms[500]!.toFixed(1)}, p95 ${ms[950]!.toFixed(1)}, max ${ms[999]!.toFixed(1)}; retries/puzzle ${(retries / 1000).toFixed(2)}; givens ${(givens / 1000).toFixed(1)}`,
  );
  return { ms, retries, givens };
}
