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

export const GAME_META: readonly GameMeta[] = [guess, wordsearch, alchemy, crossword, sudoku, mystery, klondike, spider];
export const GAME_IDS: readonly string[] = GAME_META.map((m) => m.id);

const byId = new Map(GAME_META.map((m) => [m.id, m]));
export function getMeta(id: string): GameMeta | undefined {
  return byId.get(id);
}
export function isGameId(id: unknown): id is string {
  return typeof id === 'string' && byId.has(id);
}
