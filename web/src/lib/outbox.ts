import { api, isPermanentRejection, isUnknownPlayer } from './api';
import type { KV, ProfileDb } from './idb';
import { syncState } from './sync-state.svelte';
import { toast } from './toast.svelte';
import type { ResultOut } from './types';

type Stored = ResultOut & { rejected?: 1 };

/**
 * Completed results waiting for the server. Flushed on open / online / visibility. No Background Sync API.
 * A result is only ever removed when the server ACCEPTED it (a duplicate counts as accepted: the first result
 * already stands). Refusals are kept and flagged, never dropped silently.
 */
export class Outbox {
  private flushing: Promise<number> | null = null;
  private kv = (): KV<Stored> => this.db.outbox as unknown as KV<Stored>;

  constructor(
    private db: ProfileDb,
    /** The server does not know this profile: register it again under the same id, then retry. */
    private recover?: () => Promise<boolean>,
  ) {}

  async add(r: ResultOut): Promise<void> {
    await this.kv().put(r);
  }
  /** Results the server refused get one more try (a newer server may take them). */
  async retryRejected(): Promise<void> {
    for (const r of await this.kv().all()) {
      if (r.rejected) await this.kv().update(r.id, (cur) => (cur?.rejected ? (({ rejected: _r, ...rest }) => rest)(cur) : undefined));
    }
    syncState.rejectedResults = 0;
  }
  async pending(): Promise<ResultOut[]> {
    return (await this.kv().all()).filter((r) => !r.rejected);
  }

  /** Returns how many results the server accepted. Never throws. */
  flush(): Promise<number> {
    if (this.flushing) return this.flushing;
    this.flushing = this.run().finally(() => (this.flushing = null));
    return this.flushing;
  }

  private async run(): Promise<number> {
    let accepted = 0;
    try {
      const items = await this.pending();
      for (let i = 0; i < items.length; i += 200) {
        const batch = items.slice(i, i + 200);
        try {
          accepted += await this.send(batch);
        } catch (e) {
          if (isPermanentRejection(e) && batch.length > 1) {
            // one poisoned item must not block the rest: retry one by one and flag the ones the server refuses
            for (const one of batch) {
              accepted += await this.send([one]).catch((e2) => {
                if (isPermanentRejection(e2)) return this.reject(one);
                throw e2;
              });
            }
          } else if (isPermanentRejection(e)) {
            await this.reject(batch[0]!);
          } else {
            throw e;
          }
        }
      }
    } catch {
      /* offline or server error: try again on the next trigger */
    }
    await this.countRejected();
    return accepted;
  }

  private async send(batch: ResultOut[]): Promise<number> {
    let res: { accepted: string[] };
    try {
      res = await api.results(batch);
    } catch (e) {
      if (!isUnknownPlayer(e) || !this.recover || !(await this.recover())) throw e;
      res = await api.results(batch);
    }
    for (const id of res.accepted) await this.kv().del(id);
    return res.accepted.length;
  }

  private async reject(r: ResultOut): Promise<number> {
    console.warn('result rejected by server, kept on this device', r.id);
    await this.kv().update(r.id, (cur) => (cur ? { ...cur, rejected: 1 } : undefined));
    return 0;
  }

  private async countRejected(): Promise<void> {
    const n = (await this.kv().all()).filter((r) => r.rejected).length;
    if (n > syncState.rejectedResults) toast(n === 1 ? '1 result could not be synced' : `${n} results could not be synced`);
    syncState.rejectedResults = n;
  }
}
