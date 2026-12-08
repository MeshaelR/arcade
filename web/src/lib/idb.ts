/**
 * Tiny promise wrapper over IndexedDB. One database per profile ("arcade:<profileId>"), so profiles
 * never share data. Falls back to memory when IndexedDB is unavailable (private modes), which still
 * lets the server sync carry the saves.
 */
export interface KV<T> {
  get(key: string): Promise<T | undefined>;
  put(value: T): Promise<void>;
  del(key: string): Promise<void>;
  all(): Promise<T[]>;
  /**
   * Atomic read-modify-write in ONE transaction. `fn` must be synchronous: return the row to store, or
   * undefined to leave it alone. This is how a save is adopted or marked clean without clobbering a move
   * that landed in between.
   */
  update(key: string, fn: (cur: T | undefined) => T | undefined): Promise<void>;
}

export interface ProfileDb {
  saves: KV<{ key: string; payload: unknown; dirty: 0 | 1 }>;
  outbox: KV<{ id: string }>;
  meta: KV<{ k: string; v: string }>;
  persistent: boolean;
}

const STORES = [
  ['saves', 'key'],
  ['outbox', 'id'],
  ['meta', 'k'],
] as const;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function idbKV<T>(db: IDBDatabase, store: string): KV<T> {
  const tx = (mode: IDBTransactionMode) => db.transaction(store, mode).objectStore(store);
  return {
    get: (key) => req(tx('readonly').get(key)) as Promise<T | undefined>,
    put: async (v) => void (await req(tx('readwrite').put(v))),
    del: async (key) => void (await req(tx('readwrite').delete(key))),
    all: () => req(tx('readonly').getAll()) as Promise<T[]>,
    update: (key, fn) =>
      new Promise<void>((res, rej) => {
        const t = db.transaction(store, 'readwrite');
        const os = t.objectStore(store);
        const g = os.get(key);
        g.onsuccess = () => {
          try {
            const next = fn(g.result as T | undefined);
            if (next !== undefined) os.put(next);
          } catch (e) {
            t.abort();
            rej(e);
          }
        };
        t.oncomplete = () => res();
        t.onerror = () => rej(t.error);
        t.onabort = () => rej(t.error ?? new Error('aborted'));
      }),
  };
}

function memKV<T>(keyPath: string): KV<T> {
  const m = new Map<string, T>();
  const k = (v: T) => String((v as Record<string, unknown>)[keyPath]);
  return {
    get: async (key) => m.get(key),
    put: async (v) => void m.set(k(v), structuredClone(v)),
    del: async (key) => void m.delete(key),
    all: async () => [...m.values()],
    update: async (key, fn) => {
      const next = fn(m.get(key));
      if (next !== undefined) m.set(k(next), structuredClone(next));
    },
  };
}

const memory = new Map<string, ProfileDb>();

export async function openProfileDb(profileId: string): Promise<ProfileDb> {
  try {
    if (typeof indexedDB === 'undefined') throw new Error('no indexedDB');
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const open = indexedDB.open(`arcade:${profileId}`, 1);
      open.onupgradeneeded = () => {
        for (const [name, keyPath] of STORES) if (!open.result.objectStoreNames.contains(name)) open.result.createObjectStore(name, { keyPath });
      };
      open.onsuccess = () => res(open.result);
      open.onerror = () => rej(open.error);
      open.onblocked = () => rej(new Error('blocked'));
    });
    return { saves: idbKV(db, 'saves'), outbox: idbKV(db, 'outbox'), meta: idbKV(db, 'meta'), persistent: true };
  } catch {
    let m = memory.get(profileId);
    if (!m) memory.set(profileId, (m = { saves: memKV('key'), outbox: memKV('id'), meta: memKV('k'), persistent: false }));
    return m;
  }
}
