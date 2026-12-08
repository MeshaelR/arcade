/** Reactive counters so Home and the board re-read saves when sync changes them. */
export const syncState = $state({
  /** Bumped whenever any save changes (local write or pulled from the server). */
  version: 0,
  syncing: false,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  lastOkAt: null as string | null,
  lastError: null as string | null,
  persisted: null as boolean | null,
});
