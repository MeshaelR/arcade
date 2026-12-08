import { api, ApiError } from './api';
import type { KV, ProfileDb } from './idb';
import type { ResultOut } from './types';

/** Completed results waiting for the server. Flushed on open / online / visibility. No Background Sync API. */
export class Outbox {
  private flushing: Promise<number> | null = null;
  private kv = (): KV<ResultOut> => this.db.outbox as unknown as KV<ResultOut>;

  constructor(private db: ProfileDb) {}

  async add(r: ResultOut): Promise<void> {
    await this.kv().put(r);
  }
  async pending(): Promise<ResultOut[]> {
    return this.kv().all();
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
          if (e instanceof ApiError && e.status >= 400 && e.status < 500 && batch.length > 1) {
            // one poisoned item must not block the rest: retry one by one, dropping the ones the server refuses
            for (const one of batch) accepted += await this.send([one]).catch((e2) => {
              if (e2 instanceof ApiError && e2.status >= 400 && e2.status < 500) return this.drop(one);
              throw e2;
            });
          } else if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
            await this.drop(batch[0]!);
          } else {
            throw e;
          }
        }
      }
    } catch {
      /* offline or server error: try again on the next trigger */
    }
    return accepted;
  }

  private async send(batch: ResultOut[]): Promise<number> {
    const res = await api.results(batch);
    for (const id of res.accepted) await this.kv().del(id);
    return res.accepted.length;
  }
  private async drop(r: ResultOut): Promise<number> {
    console.warn('result rejected by server, dropped', r.id);
    await this.kv().del(r.id);
    return 0;
  }
}
