import type { GameLogic, GameMeta } from './types';
import { rng } from './prng';

export interface StubPuzzle {
  seed: number;
  variant: string;
  /** Deterministic number derived from the seed so tests can compare devices. */
  target: number;
}
export interface StubState {
  finished: boolean;
  taps: number;
}

/** Placeholder logic used by every game until its agent replaces games/<id>/index.ts. */
export function makeStub(meta: GameMeta, genVersion: number): GameLogic<StubPuzzle, StubState> {
  return {
    id: meta.id,
    name: meta.name,
    kind: meta.kind,
    variants: meta.variants,
    dailyVariant: meta.dailyVariant,
    genVersion,
    generate: (seed, variant) => ({ seed, variant, target: rng(seed).int(1000) }),
    initialState: () => ({ finished: false, taps: 0 }),
    isComplete: (_p, s) => s.finished,
    score: (_p, s) => ({ solved: s.finished, moves: s.taps, hints: 0 }),
    share: (p, s, ctx) =>
      `${meta.name} ${ctx.mode === 'daily' ? ctx.day : `#${ctx.seed}`}\n${s.finished ? 'Solved' : 'Unsolved'} in ${Math.round(ctx.timeMs / 1000)}s (target ${p.target})`,
    summary: (_p, s) => (s.finished ? 'done' : `${s.taps} taps`),
  };
}
