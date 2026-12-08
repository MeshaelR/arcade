import { describe, expect, it } from 'vitest';
import { incomingWins } from './merge';

const m = (updatedAt: string, o: Partial<{ done: boolean; genVersion: number; elapsedMs: number }> = {}) => ({
  updatedAt,
  done: false,
  genVersion: 1,
  elapsedMs: 0,
  ...o,
});

describe('incomingWins', () => {
  it('newer wins', () => {
    expect(incomingWins(m('2026-01-01T00:00:00Z'), m('2026-01-01T00:00:01Z'))).toBe(true);
    expect(incomingWins(m('2026-01-01T00:00:01Z'), m('2026-01-01T00:00:00Z'))).toBe(false);
  });
  it('a finished save beats a newer unfinished one of the same genVersion', () => {
    const done = m('2026-01-01T00:00:00Z', { done: true });
    const later = m('2026-01-02T00:00:00Z');
    expect(incomingWins(done, later)).toBe(false);
    expect(incomingWins(later, done)).toBe(true);
  });
  it('the higher genVersion wins whatever the clocks and done flags say', () => {
    expect(incomingWins(m('2026-01-01T00:00:00Z', { done: true }), m('2026-01-02T00:00:00Z', { genVersion: 2 }))).toBe(true);
    // a phone on the older build sends a later, unfinished save over a finished newer-build save: refused
    expect(incomingWins(m('2026-01-01T00:00:00Z', { done: true, genVersion: 2 }), m('2026-01-02T00:00:00Z', { genVersion: 1 }))).toBe(false);
    expect(incomingWins(m('2026-01-02T00:00:00Z', { genVersion: 2 }), m('2026-01-03T00:00:00Z', { genVersion: 1 }))).toBe(false);
  });
  it('a tie goes to the larger elapsedMs, then to the stored copy', () => {
    const t = '2026-01-01T00:00:00Z';
    expect(incomingWins(m(t, { elapsedMs: 5 }), m(t, { elapsedMs: 9 }))).toBe(true);
    expect(incomingWins(m(t, { elapsedMs: 9 }), m(t, { elapsedMs: 5 }))).toBe(false);
    expect(incomingWins(m(t, { elapsedMs: 5 }), m(t, { elapsedMs: 5 }))).toBe(false);
  });
});
