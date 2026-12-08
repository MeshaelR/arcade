import { registry } from '../games/registry';
import { api, isRemovedPlayer } from './api';
import { loadBoard } from './board.svelte';
import { openProfileDb } from './idb';
import { Outbox } from './outbox';
import { forgetProfile, profile } from './profile.svelte';
import type { Profile } from './profile.svelte';
import { navigate } from './router.svelte';
import { uuid } from './seed';
import { SaveStore } from './saves';
import type { StateMerger } from './merge';
import { syncState } from './sync-state.svelte';
import { refreshToday } from './today.svelte';
import { toast } from './toast.svelte';
import type { ResultOut, SaveKey, SavePayload } from './types';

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
    const recover = () => reregister(p);
    const outbox = new Outbox(db, recover);
    const resendResults = async (finished: { key: SaveKey; payload: SavePayload }[]) => {
      for (const r of await resultsFor(p.id, finished)) await outbox.add(r);
      await outbox.flush();
    };
    const saves = new SaveStore(p.id, db, { recover, mergeFor, resendResults });
    // a result or save flagged as refused by an older build or server gets one more attempt per launch
    await Promise.all([saves.retryRejected(), outbox.retryRejected()]).catch(() => undefined);
    return { profile: p, saves, outbox };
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

/**
 * The server lost this profile (database restored from an older backup, or a new volume): register it again
 * under the same id so this device's saves and unsent results can be sent. One attempt at a time.
 */
const registering = new Map<string, Promise<boolean>>();
function reregister(p: Profile): Promise<boolean> {
  let r = registering.get(p.id);
  if (!r) {
    r = api
      .createPlayer(p.name, p.id)
      .then((got) => {
        if (got.id === p.id) return true;
        toast('This name already belongs to someone else on the server');
        return false;
      })
      .catch((e) => {
        if (isRemovedPlayer(e)) dropRemovedProfile(p);
        return false;
      })
      .finally(() => setTimeout(() => registering.delete(p.id), 30_000));
    registering.set(p.id, r);
  }
  return r;
}

/** Someone removed this profile on the server (Profiles screen). Back to "Who's playing?" instead of bringing it back. */
function dropRemovedProfile(p: Profile): void {
  if (profile.current?.id !== p.id) return;
  toast(`${p.name} was removed. Pick a name.`);
  forgetProfile(p.id);
  useProfile(null);
  navigate('/', { replace: true });
}

/**
 * Results for puzzles this device finished, rebuilt from the finished saves: the server lost the ones it was sent
 * (a restore from an older backup). The server keeps one daily per player and day, so a duplicate is harmless.
 */
async function resultsFor(playerId: string, finished: { key: SaveKey; payload: SavePayload }[]): Promise<ResultOut[]> {
  const out: ResultOut[] = [];
  for (const { key, payload } of finished) {
    const [game, kind, a] = key.split(':') as [string, string, string];
    const entry = registry[game];
    if (!entry || (kind !== 'daily' && kind !== 'random')) continue;
    try {
      const logic = (await entry.logic()).default;
      if (logic.genVersion !== payload.genVersion) continue;
      const sc = logic.score(logic.generate(payload.seed, payload.variant), payload.state);
      out.push({
        id: uuid(),
        player: playerId,
        game,
        mode: kind,
        variant: payload.variant,
        seed: payload.seed,
        genVersion: payload.genVersion,
        day: kind === 'daily' ? a : null,
        solved: payload.solved ?? sc.solved,
        timeMs: payload.elapsedMs,
        moves: sc.moves,
        hints: sc.hints,
        completedAt: payload.updatedAt,
      });
    } catch {
      /* a state this build cannot read: nothing to re-send */
    }
  }
  return out;
}

/** A game that defines merge() (alchemy) combines two diverged saves instead of letting the newer one win. */
async function mergeFor(key: string, local: { seed: number; variant: string }): Promise<StateMerger | undefined> {
  const entry = registry[key.split(':')[0]!];
  if (!entry) return undefined;
  try {
    const logic = (await entry.logic()).default;
    if (!logic.merge) return undefined;
    const puzzle = logic.generate(local.seed, local.variant);
    return (a, b) => {
      const state = logic.merge!(puzzle, a, b);
      const summary = logic.summary?.(puzzle, state);
      return summary === undefined ? { state } : { state, summary };
    };
  } catch {
    return undefined;
  }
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
  // "Today" can move while the app sits open (a phone PWA resumed next morning): re-read it whenever we might have been away.
  const checkDay = () => {
    if (refreshToday()) void refreshAll(true);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkDay();
      void refreshAll();
    } else flushBeacon();
  });
  window.addEventListener('focus', checkDay);
  window.addEventListener('pagehide', () => flushBeacon());
  setInterval(() => {
    if (document.visibilityState === 'visible') checkDay();
    if (document.visibilityState === 'visible' && navigator.onLine) void refreshAll();
  }, 45_000);
  setInterval(() => document.visibilityState === 'visible' && checkDay(), 30_000);
  if (profile.current) useProfile(profile.current);
  void navigator.storage?.persist?.().then((ok) => (syncState.persisted = ok)).catch(() => undefined);
}

function flushBeacon(): void {
  resolved?.saves.flushBeacon(); // synchronous: pagehide gives no time for awaits
}
