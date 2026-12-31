import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dailyVariantOk, dailyVariantOn, levelsOf } from '../../../games/core/daily';
import { GAME_META, getMeta } from '../../../games/meta';
import { levelFor, rememberLevel } from './challenge';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
});

describe('levels', () => {
  it('every puzzle offers at least three, each with a line about it, and its daily is one of them', () => {
    for (const m of GAME_META.filter((g) => g.kind === 'puzzle')) {
      const levels = levelsOf(m);
      expect(levels.length, m.id).toBeGreaterThanOrEqual(3);
      expect(levels.map((v) => v.id), m.id).toContain(m.dailyVariant);
      for (const v of levels) expect(v.note?.length ?? 0, `${m.id} ${v.id}`).toBeGreaterThan(10);
      expect(new Set(levels.map((v) => v.label)).size, m.id).toBe(levels.length);
    }
  });
  it('a retired level is not offered, but the game still lists it', () => {
    const m = getMeta('wordsearch')!;
    expect(levelsOf(m).some((v) => v.id === 'hard')).toBe(false);
    expect(m.variants.some((v) => v.id === 'hard')).toBe(true);
  });
  it('remembers a level per player and per game', () => {
    const ws = getMeta('wordsearch')!;
    const sp = getMeta('spider')!;
    expect(levelFor(ws, 'aaaa')).toBe('big');
    rememberLevel(ws, 'aaaa', 'giant');
    rememberLevel(sp, 'aaaa', 's4');
    expect(levelFor(ws, 'aaaa')).toBe('giant');
    expect(levelFor(sp, 'aaaa')).toBe('s4');
    expect(levelFor(ws, 'bbbb')).toBe('big');
    expect(levelFor(ws, undefined)).toBe('big');
  });
  it('falls back to the daily level when the stored one is retired, unknown or damaged', () => {
    const ws = getMeta('wordsearch')!;
    rememberLevel(ws, 'aaaa', 'hard');
    expect(levelFor(ws, 'aaaa')).toBe('big');
    store.set('arcade.levels', '{oops');
    expect(levelFor(ws, 'aaaa')).toBe('big');
    store.set('arcade.levels', 'null');
    expect(levelFor(ws, 'aaaa')).toBe('big');
  });
});

describe('the daily level changes at a midnight', () => {
  it.each([['spider', 's2', 's1'], ['wordsearch', 'normal', 'big'], ['crossword', 'mini', 'midi']])('%s: %s, then %s', (id, was, now) => {
    const m = getMeta(id)!;
    expect(dailyVariantOn(m, '2026-12-31')).toBe(was);
    expect(dailyVariantOn(m, '2027-01-01')).toBe(now);
    // a phone still on the old build plays the old level: its result counts all the same
    expect(dailyVariantOk(m, '2027-01-02', was)).toBe(true);
    expect(dailyVariantOk(m, '2027-01-02', now)).toBe(true);
    expect(dailyVariantOk(m, '2026-12-31', now)).toBe(false);
  });
  it('a game that never changed takes its own level only', () => {
    const m = getMeta('sudoku')!;
    expect(dailyVariantOn(m, '2026-01-01')).toBe('medium');
    expect(dailyVariantOk(m, '2027-01-02', 'hard')).toBe(false);
  });
});
