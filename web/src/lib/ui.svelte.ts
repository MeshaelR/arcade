/** Shared UI state. `modalCount` > 0 pauses the game timer (Sheet increments it while open). */
export const ui = $state({ modalCount: 0, needRefresh: false });
