import type { GameLogic } from '../core/types';
import { DIGEST, ELEMENTS, N, RECIPES } from './data';
import { initialState, isComplete, isState, mergeStates, movesOf } from './engine';
import type { AlchemyState } from './engine';
import { meta } from './meta';

/** Sandbox: one fixed puzzle, the whole element table (the data is bundled with this game's chunk). */
export interface AlchemyPuzzle {
  total: number;
  recipes: number;
  /** Fingerprint of alchemy.json, so a snapshot notices a data edit. */
  digest: number;
}

const alchemy: GameLogic<AlchemyPuzzle, AlchemyState> = {
  ...meta,
  genVersion: 1,
  generate: () => ({ total: N, recipes: RECIPES.length, digest: DIGEST }),
  initialState: () => initialState(),
  validate: (_p, s): s is AlchemyState => isState(s),
  merge: (_p, a, b) => mergeStates(a, b),
  isComplete: (_p, s) => isComplete(s),
  score: (_p, s) => ({ solved: isComplete(s), moves: movesOf(s), hints: s.hints }),
  share: (p, s) => {
    const n = s.found.length;
    const recent = s.found
      .slice(-5)
      .reverse()
      .map((i) => ELEMENTS[i]!.emoji)
      .join('');
    return `Alchemy ⚗️ ${n}/${p.total}${n >= p.total ? ' ✓' : ''}\n${recent}\n${movesOf(s)} pairs tried, ${s.hints} hint${s.hints === 1 ? '' : 's'}`;
  },
  summary: (p, s) => `${s.found.length}/${p.total}`,
};

export default alchemy;
