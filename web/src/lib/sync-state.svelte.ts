/** Reactive counters so Home and the board re-read saves when sync changes them. */
export const syncState = $state({
  /** Bumped whenever any save changes (local write or pulled from the server). */
  version: 0,
  syncing: false,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  lastOkAt: null as string | null,
  lastError: null as string | null,
  persisted: null as boolean | null,
  /** Epoch ms: until then opening a puzzle does not wait for the first sync (it just timed out). */
  slowUntil: 0,
  /** Saves and results the server refuses for good (kept on the device, never silently dropped). */
  rejectedSaves: 0,
  rejectedResults: 0,
});
