import { api, ApiError } from './api';
import type { ProfileDb } from './idb';
import { syncState } from './sync-state.svelte';
import type { SaveKey, SavePayload } from './types';

const PRUNE_MS = 30 * 86_400_000;
const PUSH_DEBOUNCE_MS = 2000;
const ts = (iso: string): number => Date.parse(iso);
const isSandbox = (key: string): boolean => key.endsWith(':sandbox');

interface Rec {
  key: SaveKey;
  payload: SavePayload;
  dirty: 0 | 1;
}

/**
 * Local-first saves for ONE profile. Every put() hits IndexedDB immediately (dirty=1) and schedules a
 * debounced PUT to the server. sync() = pull changes, merge last-write-wins by updatedAt, push dirty rows.
 */
export class SaveStore {
  private pending = new Map<SaveKey, SavePayload>(); // dirty rows, mirrored in memory for the synchronous pagehide flush
  private timer: ReturnType<typeof setTimeout> | undefined;
  private chain: Promise<unknown> = Promise.resolve();
  private recs = (): import('./idb').KV<Rec> => this.db.saves as unknown as import('./idb').KV<Rec>;

  constructor(
    readonly playerId: string,
    private db: ProfileDb,
  ) {}

  async get(key: SaveKey): Promise<SavePayload | undefined> {
    return (await this.recs().get(key))?.payload;
  }

  async list(): Promise<{ key: SaveKey; payload: SavePayload }[]> {
    return (await this.recs().all()).map((r) => ({ key: r.key, payload: r.payload }));
  }

  /** Write-through on every move. Resolves when IndexedDB has the row. */
  async put(key: SaveKey, payload: SavePayload): Promise<void> {
    this.pending.set(key, payload);
    await this.recs().put({ key, payload, dirty: 1 });
    syncState.version++;
    this.schedulePush();
  }

  private schedulePush(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.pushNow(), PUSH_DEBOUNCE_MS);
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.chain.then(fn);
    this.chain = p.catch(() => undefined);
    return p;
  }

  /** Push dirty rows now (used on completion). Never throws. */
  pushNow(): Promise<void> {
    clearTimeout(this.timer);
    return this.enqueue(() => this.pushDirty()).catch(() => undefined);
  }

  /** Pull + merge + push. Safe to call often. Never throws. */
  sync(): Promise<void> {
    clearTimeout(this.timer);
    return this.enqueue(async () => {
      syncState.syncing = true;
      try {
        await this.prune();
        await this.pull();
        await this.pushDirty();
        syncState.lastOkAt = new Date().toISOString();
        syncState.lastError = null;
      } catch (e) {
        syncState.lastError = e instanceof Error ? e.message : String(e);
      } finally {
        syncState.syncing = false;
      }
    }).catch(() => undefined);
  }

  /** pagehide: synchronous fire-and-forget PUTs of everything not yet confirmed (dirty flags are the safety net). */
  flushBeacon(): void {
    for (const [key, payload] of this.pending) api.putKeepalive(this.playerId, key, payload, payload.updatedAt);
  }

  private async prune(): Promise<void> {
    const cutoff = Date.now() - PRUNE_MS;
    for (const r of await this.recs().all()) {
      if (!isSandbox(r.key) && ts(r.payload.updatedAt) < cutoff) {
        await this.recs().del(r.key);
        this.pending.delete(r.key);
      }
    }
  }

  private async pull(): Promise<void> {
    const since = (await this.db.meta.get('cursor'))?.v;
    const rows = await api.pull(this.playerId, since);
    let cursor = since;
    let changed = false;
    const cutoff = Date.now() - PRUNE_MS;
    for (const row of rows) {
      const p = row.payload;
      if (!p || typeof p !== 'object' || typeof row.updatedAt !== 'string') continue;
      if (!isSandbox(row.key) && ts(row.updatedAt) < cutoff) continue;
      const local = await this.recs().get(row.key);
      if (!local || ts(row.updatedAt) > ts(local.payload.updatedAt)) {
        await this.recs().put({ key: row.key, payload: { ...p, updatedAt: row.updatedAt }, dirty: 0 });
        this.pending.delete(row.key);
        changed = true;
      }
      if (!cursor || row.receivedAt > cursor) cursor = row.receivedAt;
    }
    if (cursor && cursor !== since) await this.db.meta.put({ k: 'cursor', v: cursor });
    if (changed) syncState.version++;
  }

  private async pushDirty(): Promise<void> {
    const dirty = (await this.recs().all()).filter((r) => r.dirty === 1);
    for (const rec of dirty) {
      try {
        const win = await api.put(this.playerId, rec.key, rec.payload, rec.payload.updatedAt);
        const cur = await this.recs().get(rec.key);
        const unchanged = !cur || cur.payload.updatedAt === rec.payload.updatedAt;
        if (ts(win.updatedAt) > ts(rec.payload.updatedAt) && unchanged) {
          // the server holds a newer version (another device): adopt it
          await this.recs().put({ key: rec.key, payload: { ...win.payload, updatedAt: win.updatedAt }, dirty: 0 });
          this.pending.delete(rec.key);
          syncState.version++;
        } else if (cur && unchanged) {
          await this.recs().put({ ...cur, dirty: 0 });
          if (this.pending.get(rec.key)?.updatedAt === rec.payload.updatedAt) this.pending.delete(rec.key);
        }
      } catch (e) {
        if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) {
          // the server will never take this row (bad key / too large): stop retrying it
          console.warn('save rejected by server', rec.key, e.message);
          const cur = await this.recs().get(rec.key);
          if (cur && cur.payload.updatedAt === rec.payload.updatedAt) await this.recs().put({ ...cur, dirty: 0 });
          this.pending.delete(rec.key);
          continue;
        }
        throw e; // offline or 5xx: keep dirty, retry on the next trigger
      }
    }
  }
}
