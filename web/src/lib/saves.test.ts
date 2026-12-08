import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, isPermanentRejection } from './api';
import { openProfileDb } from './idb';
import type { ProfileDb } from './idb';
import { Outbox } from './outbox';
import { SaveStore } from './saves';
import type { ProgressRow, ResultOut, SavePayload } from './types';

// The real SaveStore and Outbox run against the in-memory IndexedDB fallback; only the network is replaced.
const net = vi.hoisted(() => ({
  pull: vi.fn(),
  put: vi.fn(),
  putKeepalive: vi.fn(),
  results: vi.fn(),
}));
vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), api: net }));

let n = 0;
const fresh = (): Promise<ProfileDb> => openProfileDb(`test${++n}`);
const pay = (state: unknown, updatedAt: string, o: Partial<SavePayload> = {}): SavePayload => ({
  state,
  elapsedMs: 1000,
  done: false,
  genVersion: 1,
  variant: 'normal',
  seed: 123,
  updatedAt,
  ...o,
});
const row = (key: string, p: SavePayload, receivedAt: string): ProgressRow => ({ key, payload: p, updatedAt: p.updatedAt, receivedAt });
const union = (a: unknown, b: unknown) => ({ state: [...new Set([...(a as number[]), ...(b as number[])])].sort((x, y) => x - y) });

beforeEach(() => {
  vi.useRealTimers();
  for (const f of Object.values(net)) f.mockReset();
  net.pull.mockResolvedValue({ rows: [], latest: undefined });
  net.put.mockImplementation(async (_p: string, key: string, payload: SavePayload, updatedAt: string) => row(key, payload, updatedAt));
});

describe('flushBeacon', () => {
  it('beacons a dated save but never a sandbox save (a stale device must not overwrite the other one)', async () => {
    const s = new SaveStore('p1', await fresh());
    await s.put('guess:daily:2026-12-08', pay({ g: 1 }, '2026-12-08T10:00:00.000Z'));
    await s.put('alchemy:sandbox', pay([1, 2, 3, 8], '2026-12-08T10:00:00.000Z', { variant: 'sandbox', seed: 0 }));
    s.flushBeacon();
    expect(net.putKeepalive).toHaveBeenCalledTimes(1);
    expect(net.putKeepalive.mock.calls[0]![1]).toBe('guess:daily:2026-12-08');
  });

  it('the sandbox row stays dirty, so the next sync pulls the other device, merges and pushes the union', async () => {
    const db = await fresh();
    const s = new SaveStore('p1', db, { mergeFor: async () => union });
    // B knows [0..3] and made one discovery (8), then left inside the debounce
    await s.put('alchemy:sandbox', pay([0, 1, 2, 3, 8], '2026-12-08T10:00:05.000Z', { variant: 'sandbox', seed: 0 }));
    s.flushBeacon();
    // meanwhile device A has pushed [0..3, 4, 5, 6]
    net.pull.mockResolvedValue({ rows: [row('alchemy:sandbox', pay([0, 1, 2, 3, 4, 5, 6], '2026-12-08T10:00:02.000Z', { variant: 'sandbox', seed: 0 }), '2026-12-08T10:00:03.000Z')], latest: '2026-12-08T10:00:03.000Z' });
    await s.sync();
    const pushed = net.put.mock.calls.at(-1)![2] as SavePayload;
    expect(pushed.state).toEqual([0, 1, 2, 3, 4, 5, 6, 8]);
    expect((await s.get('alchemy:sandbox'))!.state).toEqual([0, 1, 2, 3, 4, 5, 6, 8]);
  });
});

describe('a server that went back in time (restored from a backup)', () => {
  it('re-sends clean saves and queues results for finished puzzles', async () => {
    const db = await fresh();
    const resent: string[] = [];
    const s = new SaveStore('p1', db, { resendResults: async (f) => void resent.push(...f.map((x) => x.key)) });
    const now = Date.now();
    const t = (ms: number) => new Date(now - ms).toISOString();
    // delivered earlier: the server acknowledged both, so both are clean and the cursor is at their receivedAt
    await db.saves.put({ key: 'guess:daily:2026-12-08', payload: pay({ g: 'done' }, t(5000), { done: true, solved: true }), dirty: 0 });
    await db.saves.put({ key: 'sudoku:random:hard:41218', payload: pay({ s: 1 }, t(4000), { variant: 'hard', seed: 41218 }), dirty: 0 });
    await db.meta.put({ k: 'cursor', v: t(3000) });
    // the restored server only knows an older state: its newest row is older than our cursor
    net.pull.mockResolvedValue({ rows: [], latest: t(86_400_000) });
    await s.sync();
    expect(resent).toEqual(['guess:daily:2026-12-08']);
    const puts = net.put.mock.calls.map((c) => c[1]).sort();
    expect(puts).toEqual(['guess:daily:2026-12-08', 'sudoku:random:hard:41218']);
  });

  it('does nothing when the server is where we left it', async () => {
    const db = await fresh();
    const s = new SaveStore('p1', db, { resendResults: async () => void expect.unreachable('no resend') });
    await db.saves.put({ key: 'guess:daily:2026-12-08', payload: pay({}, '2026-12-08T10:00:00.000Z', { done: true }), dirty: 0 });
    await db.meta.put({ k: 'cursor', v: '2026-12-08T10:00:01.000Z' });
    net.pull.mockResolvedValue({ rows: [], latest: '2026-12-08T10:00:01.000Z' });
    await s.sync();
    expect(net.put).not.toHaveBeenCalled();
  });
});

describe('a refusal that is not from this app is not final', () => {
  const ok = (id: string): ResultOut => ({
    id, player: 'p1', game: 'guess', mode: 'daily', variant: 'normal', seed: 1, genVersion: 1, day: '2026-12-08',
    solved: true, timeMs: 1, moves: 1, hints: 0, completedAt: '2026-12-08T10:00:00.000Z',
  });

  it('classifies by status and code', () => {
    expect(isPermanentRejection(new ApiError(400, 'bad', 'invalid'))).toBe(true);
    expect(isPermanentRejection(new ApiError(413, 'big', 'too_large'))).toBe(true);
    for (const e of [new ApiError(404, 'page not found'), new ApiError(401, 'x', 'auth'), new ApiError(403, 'x'), new ApiError(400, 'x'), new ApiError(404, 'not found', 'invalid'), new ApiError(0, 'x'), new ApiError(503, 'x')]) {
      expect(isPermanentRejection(e)).toBe(false);
    }
  });

  it('a result survives a 404 from a proxy and is delivered when the API is back', async () => {
    const box = new Outbox(await fresh());
    await box.add(ok('result-0001'));
    net.results.mockRejectedValueOnce(new ApiError(404, 'page not found'));
    expect(await box.flush()).toBe(0);
    expect(await box.pending()).toHaveLength(1);
    net.results.mockResolvedValueOnce({ accepted: ['result-0001'] });
    expect(await box.flush()).toBe(1);
    expect(await box.pending()).toHaveLength(0);
  });

  it('a save survives a 401 and goes out on the next sync; a real invalid is kept aside and retried on the next launch', async () => {
    const s = new SaveStore('p1', await fresh());
    await s.put('guess:daily:2026-12-08', pay({ g: 1 }, '2026-12-08T10:00:00.000Z', { done: true }));
    net.put.mockRejectedValueOnce(new ApiError(401, 'Unauthorized'));
    await s.sync();
    net.put.mockClear();
    await s.sync();
    expect(net.put).toHaveBeenCalledTimes(1);

    await s.put('guess:random:normal:12345', pay({ g: 2 }, '2026-12-08T10:01:00.000Z', { seed: 12345 }));
    net.put.mockRejectedValueOnce(new ApiError(400, 'bad', 'invalid'));
    await s.sync();
    net.put.mockClear();
    await s.sync();
    expect(net.put).not.toHaveBeenCalled(); // flagged, not hammered
    await s.retryRejected();
    await s.sync();
    expect(net.put).toHaveBeenCalledTimes(1);
  });
});
