/**
 * Static metadata for ALL games. Imported by the home screen and the server, so it
 * must never import game logic. Each game owns games/<id>/meta.ts; this file only
 * collects them and is NOT edited when a game is implemented.
 */
import type { GameMeta } from './core/types';
import { meta as guess } from './guess/meta';
import { meta as wordsearch } from './wordsearch/meta';
import { meta as alchemy } from './alchemy/meta';
import { meta as crossword } from './crossword/meta';
import { meta as sudoku } from './sudoku/meta';
import { meta as mystery } from './mystery/meta';
import { meta as klondike } from './klondike/meta';
import { meta as spider } from './spider/meta';
import { meta as kindlewood } from './kindlewood/meta';
import { meta as cove } from './cove/meta';
import { meta as demo } from './demo/meta';

/** Everything the server validates against, fixture games included. */
export const ALL_GAME_META: readonly GameMeta[] = [guess, crossword, wordsearch, sudoku, mystery, klondike, spider, alchemy, kindlewood, cove, demo];
export const ALL_GAME_IDS: readonly string[] = ALL_GAME_META.map((m) => m.id);
/** The games people see: Home tiles skip `hidden` fixtures. */
export const GAME_META: readonly GameMeta[] = ALL_GAME_META.filter((m) => !m.hidden);
export const GAME_IDS: readonly string[] = GAME_META.map((m) => m.id);

const byId = new Map(ALL_GAME_META.map((m) => [m.id, m]));
export function getMeta(id: string): GameMeta | undefined {
  return byId.get(id);
}
export function isGameId(id: unknown): id is string {
  return typeof id === 'string' && byId.has(id);
}
