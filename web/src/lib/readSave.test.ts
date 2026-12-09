import { describe, expect, it } from 'vitest';
import type { GameLogic } from '../../../games/core/types';
import { readSave } from './readSave';
import type { SavePayload } from './types';

interface S {
  n: number;
}
const base: SavePayload = { state: { n: 3 }, elapsedMs: 4200, done: false, genVersion: 1, variant: 'a', seed: 7, summary: 'old', updatedAt: '2026-12-01T10:00:00.000Z' };
const logic = (over: Partial<GameLogic<unknown, unknown>> = {}): GameLogic<unknown, unknown> =>
  ({
    genVersion: 2,
    score: (_p: unknown, s: unknown) => ({ solved: (s as S).n > 5, moves: (s as S).n, hints: 0 }),
    isComplete: (_p: unknown, s: unknown) => (s as S).n > 5,
    migrate: (_p: unknown, s: unknown) => ({ n: (s as S).n + 10 }),
    ...over,
  }) as unknown as GameLogic<unknown, unknown>;

describe('readSave', () => {
  it('passes a save of the current genVersion through untouched', () => {
    const saved = { ...base, genVersion: 2 };
    const r = readSave(logic(), null, saved, 'a')!;
    expect(r.migrated).toBe(false);
    expect(r.payload).toBe(saved);
  });

  it('migrates an older save, keeping time, done, solved, seed, summary and the move clock, and stamps the new genVersion', () => {
    const saved = { ...base, done: true, solved: true };
    const r = readSave(logic(), null, saved, 'a')!;
    expect(r.migrated).toBe(true);
    expect(r.payload).toEqual({ ...saved, state: { n: 13 }, genVersion: 2 });
    expect(saved.state).toEqual({ n: 3 }); // the stored row is not mutated
  });

  it('discards an older save when the game has no migrate, or migrate returns null, or throws', () => {
    expect(readSave(logic({ migrate: undefined }), null, base, 'a')).toBeNull();
    expect(readSave(logic({ migrate: () => null }), null, base, 'a')).toBeNull();
    expect(readSave(logic({ migrate: () => { throw new Error('x'); } }), null, base, 'a')).toBeNull();
  });

  it('discards a save from a newer build, and one of another variant', () => {
    expect(readSave(logic(), null, { ...base, genVersion: 3 }, 'a')).toBeNull();
    expect(readSave(logic(), null, { ...base, genVersion: 2 }, 'b')).toBeNull();
  });

  it('validates the migrated state with the game\'s validate', () => {
    const l = logic({ validate: (_p: unknown, s: unknown) => (s as S).n < 12 });
    expect(readSave(l, null, base, 'a')).toBeNull(); // 3 -> 13 is refused
    expect(readSave(l, null, { ...base, state: { n: 1 } }, 'a')!.payload.state).toEqual({ n: 11 });
  });

  it('refuses a state score() cannot read', () => {
    expect(readSave(logic({ migrate: () => null as never, score: () => { throw new Error('bad'); } }), null, { ...base, genVersion: 2 }, 'a')).toBeNull();
  });
});
