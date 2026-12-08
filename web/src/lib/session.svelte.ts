import { loadBoard } from './board.svelte';
import { openProfileDb } from './idb';
import { Outbox } from './outbox';
import { profile } from './profile.svelte';
import type { Profile } from './profile.svelte';
import { SaveStore } from './saves';
import { syncState } from './sync-state.svelte';

export interface Session {
  profile: Profile;
  saves: SaveStore;
  outbox: Outbox;
}

/** Bumped each time a different profile's session finishes opening. */
export const sessionState = $state({ openedFor: null as string | null });

let current: Promise<Session> | null = null;
let resolved: Session | null = null;
let lastRefresh = 0;

/** Open (or reopen) the local stores for a profile and start syncing. Offline-safe. */
export function useProfile(p: Profile | null): void {
  resolved = null;
  if (!p) {
    current = null;
    sessionState.openedFor = null;
    return;
  }
  const open = (async (): Promise<Session> => {
    const db = await openProfileDb(p.id);
    return { profile: p, saves: new SaveStore(p.id, db), outbox: new Outbox(db) };
  })();
  current = open;
  void open.then((s) => {
    if (current !== open) return;
    resolved = s;
    sessionState.openedFor = p.id;
    syncState.version++;
    void refreshAll(true);
  });
}

export function getSession(): Promise<Session> {
  if (!current) return Promise.reject(new Error('no profile chosen'));
  return current;
}

/** Everything that talks to the server: saves, outbox, board. Throttled unless forced. */
export async function refreshAll(force = false): Promise<void> {
  if (!current) return;
  const now = Date.now();
  if (!force && now - lastRefresh < 8000) return;
  lastRefresh = now;
  const s = await current;
  await s.outbox.flush();
  await s.saves.sync();
  await loadBoard();
}

/** Flush the outbox, push saves, refresh the board right after a puzzle is completed. */
export async function afterResult(): Promise<void> {
  if (!current) return;
  const s = await current;
  await s.outbox.flush();
  await s.saves.pushNow();
  await loadBoard();
}

export function startLifecycle(): void {
  const online = () => {
    syncState.online = true;
    void refreshAll(true);
  };
  window.addEventListener('online', online);
  window.addEventListener('offline', () => (syncState.online = false));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshAll();
    else flushBeacon();
  });
  window.addEventListener('pagehide', () => flushBeacon());
  setInterval(() => {
    if (document.visibilityState === 'visible' && navigator.onLine) void refreshAll();
  }, 45_000);
  if (profile.current) useProfile(profile.current);
  void navigator.storage?.persist?.().then((ok) => (syncState.persisted = ok)).catch(() => undefined);
}

function flushBeacon(): void {
  resolved?.saves.flushBeacon(); // synchronous: pagehide gives no time for awaits
}
