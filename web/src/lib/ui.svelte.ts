/** Shared UI state. `modalCount` > 0 pauses the game timer (Sheet increments it while open). */
export const ui = $state({
  modalCount: 0,
  needRefresh: false,
  /** Set by UpdatePrompt once a new service worker is waiting: applies it and reloads. */
  applyUpdate: null as (() => void) | null,
});
