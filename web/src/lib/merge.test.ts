import { describe, expect, it } from 'vitest';
import { mergePayloads } from './merge';
import type { SavePayload } from './types';

const sv = (state: number[], updatedAt: string, over: Partial<SavePayload> = {}): SavePayload => ({
  state,
  elapsedMs: 0,
  done: false,
  genVersion: 1,
  variant: 'sandbox',
  seed: 0,
  updatedAt,
  ...over,
});
const union = (a: unknown, b: unknown) => {
  const state = [...new Set([...(a as number[]), ...(b as number[])])].sort((x, y) => x - y);
  return { state, summary: `${state.length}` };
};

describe('mergePayloads', () => {
  it('unions two diverged sandbox saves and stamps a time newer than both', () => {
    const phone = sv([1, 2, 3], '2026-12-08T10:00:00.000Z', { elapsedMs: 5 });
    const pc = sv([1, 2, 3, 4, 5], '2026-12-08T11:00:00.000Z', { elapsedMs: 9 });
    const m = mergePayloads(phone, pc, union, Date.parse('2026-12-08T09:00:00.000Z'));
    expect(m.state).toEqual([1, 2, 3, 4, 5]);
    expect(m.summary).toBe('5');
    expect(m.elapsedMs).toBe(9);
    expect(Date.parse(m.updatedAt)).toBeGreaterThan(Date.parse(pc.updatedAt));
    // the other device with an extra discovery merges to the same thing
    const other = mergePayloads(sv([1, 2, 3, 9], '2026-12-08T10:30:00.000Z'), m, union);
    expect(other.state).toEqual([1, 2, 3, 4, 5, 9]);
  });
});
