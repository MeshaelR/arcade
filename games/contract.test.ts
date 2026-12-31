import { describe, expect, it } from 'vitest';
import { ALL_GAME_IDS, ALL_GAME_META, GAME_IDS, getMeta } from './meta';
import type { GameLogic } from './core/types';

const SEEDS = Array.from({ length: 50 }, (_, i) => (i * 7919 + 10000) % 90000 + 10000);

describe('meta', () => {
  it('lists the ten games with unique ids', () => {
    expect(GAME_IDS).toEqual(['guess', 'crossword', 'wordsearch', 'sudoku', 'mystery', 'klondike', 'spider', 'alchemy', 'kindlewood', 'cove']);
    expect(new Set(GAME_IDS).size).toBe(GAME_IDS.length);
  });
  it.each(ALL_GAME_META.map((m) => [m.id, m] as const))('%s meta is well formed', (_id, m) => {
    expect(m.name.length).toBeGreaterThan(0);
    expect(m.icon.length).toBeGreaterThan(0);
    expect(m.variants.length).toBeGreaterThan(0);
    expect(m.variants.map((v) => v.id)).toContain(m.dailyVariant);
    expect(new Set(m.variants.map((v) => v.id)).size).toBe(m.variants.length);
    for (const v of m.variants) expect(v.id).toMatch(/^[a-z0-9-]{1,24}$/);
    expect(getMeta(m.id)).toBe(m);
  });
  it('never calls the guess game by a trademarked name', () => {
    expect(getMeta('guess')?.name.toLowerCase()).not.toContain('wordle');
  });
});

describe.each(ALL_GAME_IDS)('game contract: %s', (id) => {
  const load = async () => (await import(`./${id}/index.ts`)).default as GameLogic;

  it('logic agrees with meta', async () => {
    const g = await load();
    const m = getMeta(id)!;
    expect(g.id).toBe(m.id);
    expect(g.name).toBe(m.name);
    expect(g.kind).toBe(m.kind);
    expect(g.dailyVariant).toBe(m.dailyVariant);
    expect(g.variants).toEqual(m.variants);
    expect(Number.isInteger(g.genVersion) && g.genVersion >= 1).toBe(true);
  });

  it('generate is deterministic; state round-trips JSON; share is a string', async () => {
    const g = await load();
    for (const v of g.variants) {
      for (const seed of SEEDS) {
        const a = g.generate(seed, v.id);
        const b = g.generate(seed, v.id);
        expect(a).toEqual(b);
        const s = g.initialState(a);
        expect(JSON.parse(JSON.stringify(s))).toEqual(s);
        // a state read back from a save (JSON) must still be usable, and a fresh one must stay small
        const back = JSON.parse(JSON.stringify(s));
        expect(() => g.isComplete(a, back)).not.toThrow();
        expect(() => g.score(a, back)).not.toThrow();
        expect(JSON.stringify(s).length).toBeLessThan(20_000);
        if (g.validate) expect(g.validate(a, back)).toBe(true);
        if (g.merge) expect(g.merge(a, s, back)).toEqual(s); // idempotent
        expect(typeof g.share(a, s, { mode: 'random', seed, variant: v.id, timeMs: 1234 })).toBe('string');
        expect(typeof g.isComplete(a, s)).toBe('boolean');
        const sc = g.score(a, s);
        expect(typeof sc.solved).toBe('boolean');
        expect(Number.isInteger(sc.moves) && sc.moves >= 0).toBe(true);
        expect(Number.isInteger(sc.hints) && sc.hints >= 0).toBe(true);
        if (g.summary) expect(typeof g.summary(a, s)).toBe('string');
      }
    }
  });
});
