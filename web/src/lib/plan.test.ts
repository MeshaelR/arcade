import { describe, expect, it } from 'vitest';
import { dailySeed } from '../../../games/core/daily';
import { resolvePlan } from './plan';

describe('resolvePlan', () => {
  it('daily: Toronto day -> seed + key', () => {
    const p = resolvePlan('guess', null, null, '2026-12-08')!;
    expect(p.mode).toBe('daily');
    expect(p.seed).toBe(dailySeed('guess', '2026-12-08'));
    expect(p.key).toBe('guess:daily:2026-12-08');
    expect(p.variant).toBe('normal');
  });
  it('random: seed and variant from the URL, bad variant falls back', () => {
    expect(resolvePlan('sudoku', 48213, 'hard', 'x')!.key).toBe('sudoku:random:hard:48213');
    expect(resolvePlan('sudoku', 48213, 'nonsense', 'x')!.variant).toBe('medium');
  });
  it('sandbox ignores seed and has one save', () => {
    const p = resolvePlan('alchemy', 12345, null, '2026-12-08')!;
    expect(p.mode).toBe('sandbox');
    expect(p.key).toBe('alchemy:sandbox');
    expect(p.seed).toBe(0);
  });
  it('unknown game', () => {
    expect(resolvePlan('nope', null, null, '2026-12-08')).toBeNull();
  });
});
