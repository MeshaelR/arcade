import { makeStub } from '../core/stub';
import type { StubPuzzle, StubState } from '../core/stub';
import type { GameLogic } from '../core/types';
import { meta } from './meta';

// Permanent fixture for the shell's end-to-end tests (saves, results, board, offline). Do not replace it.

/**
 * genVersion 2 exists to exercise the shell's migration path (GameLogic.migrate). A version 1 save held `{ taps }`, and
 * `finished` was added later. Migration marks itself by adding MIGRATED_BONUS to the taps, so a test can see that the
 * migrated state, not a fresh one, is on screen. Two taps values are traps: -1 makes migrate return null, -2 makes it throw.
 */
export const MIGRATED_BONUS = 1000;
const base = makeStub(meta, 2);

const logic: GameLogic<StubPuzzle, StubState> = {
  ...base,
  migrate(_puzzle, state, fromGenVersion) {
    if (fromGenVersion !== 1 || !state || typeof state !== 'object') return null;
    const s = state as { taps?: unknown; finished?: unknown };
    if (typeof s.taps !== 'number' || s.taps === -1) return null;
    if (s.taps === -2) throw new Error('demo: migrate was asked to throw');
    return { finished: s.finished === true, taps: s.taps + MIGRATED_BONUS };
  },
};
export default logic;
