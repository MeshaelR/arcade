import { incomingWins } from '../../../games/core/merge';
import { api, isPermanentRejection, isUnknownPlayer } from './api';
import type { KV, ProfileDb } from './idb';
import { mergePayloads } from './merge';
import type { StateMerger } from './merge';
import { syncState } from './sync-state.svelte';
import { toast } from './toast.svelte';
import type { SaveKey, SavePayload } from './types';

const PRUNE_MS = 30 * 86_400_000;
const PUSH_DEBOUNCE_MS = 2000;
const ts = (iso: string): number => Date.parse(iso);
const isSandbox = (key: string): boolean => key.endsWith(':sandbox');

interface Rec {
  key: SaveKey;
  payload: SavePayload;
  dirty: 0 | 1;
  /** The server refuses this exact payload for good. Kept, not retried; the next move writes a fresh row. */
  rejected?: 1;
}

export interface SaveHooks {
  mergeFor?: (key: SaveKey, payload: SavePayload) => Promise<StateMerger | undefined>;
  /** The server does not know this profile (database restored from an older backup): register it again under the same id. */
  recover?: () => Promise<boolean>;
  /**
   * The server lost data it had acknowledged (profile re-registered, or the database went back in time): queue a result for
   * every finished puzzle in `finished`, because the results this device already delivered are gone from the server too.
   */
  resendResults?: (finished: { key: SaveKey; payload: SavePayload }[]) => Promise<void>;
}

/**
 * Local-first saves for ONE profile. Every put() hits IndexedDB immediately (dirty=1) and schedules a
 * debounced PUT to the server. sync() = pull changes, merge (last write wins, a finished save is sticky,
 * a game's own merge when it has one), push dirty rows. IndexedDB read-modify-writes are single
 * transactions, so a move can never be overwritten by a sync that read an older copy.
 */
export class SaveStore {
  private pending = new Map<SaveKey, SavePayload>(); // dirty rows, mirrored in memory for the synchronous pagehide flush
  private timer: ReturnType<typeof setTimeout> | undefined;
  private chain: Promise<unknown> = Promise.resolve();
  private recs = (): KV<Rec> => this.db.saves as unknown as KV<Rec>;

  constructor(
    readonly playerId: string,
    private db: ProfileDb,
    private hooks: SaveHooks = {},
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
    // pull first: a game that can merge must see the other device's save before ours is pushed over it
    this.timer = setTimeout(() => void this.sync(), PUSH_DEBOUNCE_MS);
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

  /**
   * pagehide: synchronous fire-and-forget PUTs of everything not yet confirmed (dirty flags are the safety net).
   * Never a sandbox save: a game that can merge (alchemy) must see the other device's save first, and a beacon cannot
   * pull. A stale device that made one move and left would otherwise overwrite everything the other device found since
   * it last synced. The row stays dirty in IndexedDB, and the next open pulls, merges and pushes the union.
   */
  flushBeacon(): void {
    for (const [key, payload] of this.pending) if (!isSandbox(key)) api.putKeepalive(this.playerId, key, payload, payload.updatedAt);
  }

  /**
   * The server lost what it had acknowledged (the profile was re-registered, or the database was restored from an older
   * backup): everything local is news to it. Saves go back as dirty rows, finished puzzles as results.
   */
  async markAllDirty(): Promise<void> {
    await this.db.meta.del('cursor');
    const all = await this.recs().all();
    for (const r of all) {
      await this.recs().update(r.key, (cur) => (cur ? { key: cur.key, payload: cur.payload, dirty: 1 } : undefined));
    }
    const cutoff = Date.now() - PRUNE_MS;
    const finished = all.filter((r) => !isSandbox(r.key) && r.payload.done && ts(r.payload.updatedAt) >= cutoff);
    if (finished.length) await this.hooks.resendResults?.(finished.map((r) => ({ key: r.key, payload: r.payload }))).catch(() => undefined);
  }

  /** Saves the server refused (flagged `rejected`) get one more try, e.g. on the next launch: a newer server may take them. */
  async retryRejected(): Promise<void> {
    for (const r of await this.recs().all()) {
      if (r.rejected) await this.recs().update(r.key, (cur) => (cur?.rejected ? { key: cur.key, payload: cur.payload, dirty: cur.dirty } : undefined));
    }
    syncState.rejectedSaves = 0;
  }

  private async withRecovery<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (isUnknownPlayer(e) && this.hooks.recover && (await this.hooks.recover())) {
        await this.markAllDirty();
        return await fn();
      }
      throw e;
    }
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

  private forget(key: SaveKey, upTo: string): void {
    const p = this.pending.get(key);
    if (p && ts(p.updatedAt) <= ts(upTo)) this.pending.delete(key);
  }

  private async pull(): Promise<void> {
    let since = (await this.db.meta.get('cursor'))?.v;
    let got = await this.withRecovery(() => api.pull(this.playerId, since));
    if (since && got.latest !== undefined && since > got.latest) {
      // The server's newest row for us is OLDER than what we already pulled: it went back in time (restored from a backup).
      // Rows it acknowledged since are gone, and our clean flags and delivered results are no longer true. Send everything again.
      await this.markAllDirty();
      since = undefined;
      got = await this.withRecovery(() => api.pull(this.playerId, since));
    }
    const rows = got.rows;
    let cursor = since;
    let changed = false;
    const cutoff = Date.now() - PRUNE_MS;
    for (const row of rows) {
      const p = row.payload;
      if (!p || typeof p !== 'object' || typeof row.updatedAt !== 'string') continue;
      if (!isSandbox(row.key) && ts(row.updatedAt) < cutoff) continue;
      const remote: SavePayload = { ...p, updatedAt: row.updatedAt };
      const merger = await this.mergerIfDirty(row.key, remote);
      let adopted = undefined as SavePayload | undefined;
      await this.recs().update(row.key, (cur) => {
        if (!cur) return (adopted = remote), { key: row.key, payload: remote, dirty: 0 };
        if (cur.dirty === 1 && merger && remote.updatedAt !== cur.payload.updatedAt) {
          adopted = mergePayloads(cur.payload, remote, merger);
          return { key: row.key, payload: adopted, dirty: 1 };
        }
        if (incomingWins(cur.payload, remote)) return (adopted = remote), { key: row.key, payload: remote, dirty: 0 };
        return undefined;
      });
      if (adopted) {
        changed = true;
        this.forget(row.key, adopted.updatedAt);
      }
      if (!cursor || row.receivedAt > cursor) cursor = row.receivedAt;
    }
    if (cursor && cursor !== since) await this.db.meta.put({ k: 'cursor', v: cursor });
    if (changed) syncState.version++;
  }

  /** Only games with their own merge() need the logic loaded, and only when a local edit is waiting. */
  private async mergerIfDirty(key: SaveKey, remote: SavePayload): Promise<StateMerger | undefined> {
    if (!this.hooks.mergeFor) return undefined;
    const local = await this.recs().get(key);
    if (!local || local.dirty !== 1 || local.payload.updatedAt === remote.updatedAt) return undefined;
    return this.hooks.mergeFor(key, local.payload);
  }

  private async countRejected(): Promise<void> {
    const n = (await this.recs().all()).filter((r) => r.rejected).length;
    if (n > syncState.rejectedSaves) toast(n === 1 ? '1 save could not be synced' : `${n} saves could not be synced`);
    syncState.rejectedSaves = n;
  }

  private async pushDirty(): Promise<void> {
    const dirty = (await this.recs().all()).filter((r) => r.dirty === 1 && !r.rejected);
    for (const rec of dirty) {
      try {
        const sent = rec.payload;
        const win = await this.withRecovery(() => api.put(this.playerId, rec.key, sent, sent.updatedAt));
        const remote: SavePayload = { ...win.payload, updatedAt: win.updatedAt };
        const merger = win.updatedAt !== sent.updatedAt ? await this.hooks.mergeFor?.(rec.key, sent) : undefined;
        let adopted = false as boolean;
        await this.recs().update(rec.key, (cur) => {
          if (!cur || cur.payload.updatedAt !== sent.updatedAt) return undefined; // a newer move landed meanwhile: stays dirty
          if (win.updatedAt === sent.updatedAt) return { key: cur.key, payload: cur.payload, dirty: 0 };
          // the server holds a different version (another device, or a finished save): adopt it, or merge when the game can
          adopted = true;
          if (merger) return { key: cur.key, payload: mergePayloads(cur.payload, remote, merger), dirty: 1 };
          return { key: cur.key, payload: remote, dirty: 0 };
        });
        this.forget(rec.key, sent.updatedAt);
        if (adopted) {
          syncState.version++;
          if (merger) this.schedulePush();
        }
      } catch (e) {
        if (isPermanentRejection(e)) {
          // The server will not take this payload (too large, bad shape). Keep it on the device, stop retrying it, say so.
          console.warn('save rejected by server', rec.key, e instanceof Error ? e.message : e);
          await this.recs().update(rec.key, (cur) => (cur && cur.payload.updatedAt === rec.payload.updatedAt ? { ...cur, rejected: 1 } : undefined));
          this.pending.delete(rec.key);
          continue;
        }
        throw e; // offline, 5xx, or a profile the server could not be taught again: keep dirty, retry on the next trigger
      }
    }
    await this.countRejected();
  }
}
