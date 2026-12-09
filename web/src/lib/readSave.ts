import type { GameLogic } from '../../../games/core/types';
import type { SavePayload } from './types';

type AnyLogic = GameLogic<unknown, unknown>;

export interface ReadSave {
  /** The payload as the CURRENT build would hold it: same fields as stored, a migrated state, the current genVersion. */
  payload: SavePayload;
  /** The stored row was written under an older genVersion and the game's migrate() carried it forward. */
  migrated: boolean;
}

/**
 * Turn a stored save into something this build can show, or null when it cannot (the caller then starts over).
 *  - another variant: null
 *  - a HIGHER genVersion (written by a newer build than this one): null, we cannot know its shape
 *  - a LOWER genVersion: the game's optional migrate(puzzle, state, fromGenVersion) maps it forward. No migrate, a
 *    null result or a throw means discard. elapsedMs, done, solved, seed, summary and updatedAt are kept as stored.
 *  - then the game's own validate() (when it has one) and a dry run of score() / isComplete() must accept the state.
 * Pure: it neither writes nor mutates `saved`.
 */
export function readSave(logic: AnyLogic, puzzle: unknown, saved: SavePayload, variant: string): ReadSave | null {
  if (saved.variant !== variant || !Number.isInteger(saved.genVersion) || saved.genVersion > logic.genVersion) return null;
  let payload = saved;
  let migrated = false;
  try {
    if (saved.genVersion < logic.genVersion) {
      if (!logic.migrate) return null;
      const state = logic.migrate(puzzle, saved.state, saved.genVersion);
      if (state === null || state === undefined) return null;
      payload = { ...saved, state, genVersion: logic.genVersion };
      migrated = true;
    }
    if (logic.validate && !logic.validate(puzzle, payload.state)) return null;
    logic.score(puzzle, payload.state);
    if (!payload.done) logic.isComplete(puzzle, payload.state);
  } catch {
    return null;
  }
  return { payload, migrated };
}
