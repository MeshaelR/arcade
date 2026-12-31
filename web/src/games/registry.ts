import type { Component } from 'svelte';
import type { GameLogic, GameProps } from '../../../games/core/types';

/**
 * id -> lazy loaders. All games are listed once and NEVER edited when a game is implemented:
 * a game agent only replaces games/<id>/index.ts and web/src/games/<id>/Game.svelte.
 * (Adding a new game = one line here + games/meta.ts line + the two folders.)
 */
export interface GameEntry {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  logic: () => Promise<{ default: GameLogic<any, any> }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  component: () => Promise<{ default: Component<GameProps<any, any>> }>;
}

export const registry: Record<string, GameEntry> = {
  cove: { logic: () => import('../../../games/cove/index'), component: () => import('./cove/Game.svelte') },
  guess: { logic: () => import('../../../games/guess/index'), component: () => import('./guess/Game.svelte') },
  wordsearch: { logic: () => import('../../../games/wordsearch/index'), component: () => import('./wordsearch/Game.svelte') },
  kindlewood: { logic: () => import('../../../games/kindlewood/index'), component: () => import('./kindlewood/Game.svelte') },
  alchemy: { logic: () => import('../../../games/alchemy/index'), component: () => import('./alchemy/Game.svelte') },
  crossword: { logic: () => import('../../../games/crossword/index'), component: () => import('./crossword/Game.svelte') },
  sudoku: { logic: () => import('../../../games/sudoku/index'), component: () => import('./sudoku/Game.svelte') },
  mystery: { logic: () => import('../../../games/mystery/index'), component: () => import('./mystery/Game.svelte') },
  klondike: { logic: () => import('../../../games/klondike/index'), component: () => import('./klondike/Game.svelte') },
  demo: { logic: () => import('../../../games/demo/index'), component: () => import('./demo/Game.svelte') },
  spider: { logic: () => import('../../../games/spider/index'), component: () => import('./spider/Game.svelte') },
};
