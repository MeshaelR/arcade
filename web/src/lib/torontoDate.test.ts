import { describe, expect, it } from 'vitest';
import { addDays, dayLabel, torontoDay } from './torontoDate';

describe('torontoDay', () => {
  it('uses Toronto, not UTC (winter, UTC-5)', () => {
    expect(torontoDay(new Date('2026-12-08T03:00:00Z'))).toBe('2026-12-07');
    expect(torontoDay(new Date('2026-12-08T05:00:00Z'))).toBe('2026-12-08');
  });
  it('handles daylight time (UTC-4)', () => {
    expect(torontoDay(new Date('2026-07-01T03:30:00Z'))).toBe('2026-06-30');
    expect(torontoDay(new Date('2026-07-01T04:00:00Z'))).toBe('2026-07-01');
  });
  it('addDays crosses month and year', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('dayLabel is short', () => {
    expect(dayLabel('2026-12-08')).toMatch(/Dec/);
  });
});
