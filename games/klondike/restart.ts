import { initialKState } from './rules';
import type { KPuzzle, KState } from './rules';

/**
 * "Restart" puts the deal back to how it was dealt but keeps what has been spent on it: the move and hint counts.
 * The undo list starts over (nothing left to take back), and the shell's clock is not touched at all.
 */
export function restartState(p: KPuzzle, s: KState): KState {
  return { ...initialKState(p), moves: s.moves, hints: s.hints };
}
