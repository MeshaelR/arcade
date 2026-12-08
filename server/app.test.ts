import { beforeEach, describe, expect, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import type { Hono } from 'hono';
import { dailySeed } from '../games/core/daily';
import { createApp, computeStreak, addDays } from './app';
import { backupTo } from './backups';
import { openDb, pruneProgress } from './db';

let db: Database;
let app: Hono;
let clock = Date.parse('2026-12-08T15:00:00Z');

beforeEach(() => {
  db = openDb(':memory:');
  clock = Date.parse('2026-12-08T15:00:00Z');
  app = createApp({ db, now: () => clock });
});

const j = (body: unknown, method = 'POST'): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
async function player(name: string): Promise<{ id: string; name: string }> {
  const r = await app.request('/api/players', j({ name }));
  expect(r.status).toBe(200);
  return (await r.json()) as { id: string; name: string };
}
let n = 0;
function result(p: string, over: Record<string, unknown> = {}) {
  const day = '2026-12-08';
  return {
    id: `res-${p}-${++n}-abcdefgh`,
    player: p,
    game: 'guess',
    mode: 'daily',
    variant: 'normal',
    seed: dailySeed('guess', day),
    genVersion: 1,
    day,
    solved: true,
    timeMs: 60000,
    moves: 4,
    hints: 0,
    completedAt: '2026-12-08T14:00:00.000Z',
    ...over,
  };
}
const post = (items: unknown) => app.request('/api/results', j(items));
const board = async (date: string) => (await (await app.request(`/api/board?date=${date}`)).json()) as any;

describe('health', () => {
  test('healthz is ok and headers are set', async () => {
    const r = await app.request('/healthz');
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(r.headers.get('referrer-policy')).toBeTruthy();
  });
  test('healthz fails when the db is closed', async () => {
    db.close();
    expect((await app.request('/healthz')).status).toBe(503);
  });
  test('unknown api path is a JSON 404', async () => {
    const r = await app.request('/api/nope');
    expect(r.status).toBe(404);
  });
});

describe('players', () => {
  test('create, list, case-insensitive uniqueness returns the existing row', async () => {
    const a = await player('  Alex  ');
    expect(a.name).toBe('Alex');
    expect(a.id).toMatch(/^[a-z0-9]{10}$/);
    const again = await player('alex');
    expect(again.id).toBe(a.id);
    expect(again.name).toBe('Alex');
    await player('Sam');
    const list = (await (await app.request('/api/players')).json()) as unknown[];
    expect(list.length).toBe(2);
  });
  test('validation', async () => {
    for (const bad of ['', '   ', 'x'.repeat(21), 'a<b', 'a\u0000b', 5, null]) {
      expect((await app.request('/api/players', j({ name: bad }))).status).toBe(400);
    }
    expect((await app.request('/api/players', { method: 'POST', body: 'not json' })).status).toBe(400);
    expect((await app.request('/api/players', j([1]))).status).toBe(400);
  });
  test('at most 12 players', async () => {
    for (let i = 0; i < 12; i++) await player(`p${i}`);
    expect((await app.request('/api/players', j({ name: 'extra' }))).status).toBe(409);
    expect((await app.request('/api/players', j({ name: 'P3' }))).status).toBe(200);
  });
});

describe('results', () => {
  test('idempotent on id and first result per key wins', async () => {
    const p = await player('Alex');
    const first = result(p.id, { timeMs: 111 });
    let r = await post([first]);
    expect(await r.json()).toEqual({ accepted: [first.id] });
    r = await post([first]); // same id again
    expect(r.status).toBe(200);
    const second = result(p.id, { timeMs: 999 }); // different id, same unique key
    r = await post([second]);
    expect(((await r.json()) as any).accepted).toEqual([second.id]);
    const rows = db.query('SELECT time_ms FROM results').all() as { time_ms: number }[];
    expect(rows.length).toBe(1);
    expect(rows[0]!.time_ms).toBe(111);
    expect((await board('2026-12-08')).players[0].games.guess.daily.timeMs).toBe(111);
  });
  test('validation: strict, whole batch rejected', async () => {
    const p = await player('Alex');
    const ok = result(p.id);
    const cases: Record<string, unknown>[] = [
      { ...ok, game: 'nope' },
      { ...ok, game: 'alchemy', variant: 'sandbox' },
      { ...ok, mode: 'sandbox' },
      { ...ok, variant: 'impossible' },
      { ...ok, seed: 5 },
      { ...ok, day: '2026-13-40' },
      { ...ok, day: undefined },
      { ...ok, timeMs: -1 },
      { ...ok, moves: 1.5 },
      { ...ok, solved: 'yes' },
      { ...ok, id: 'short' },
      { ...ok, player: 'unknownplayer' },
      { ...ok, completedAt: 'yesterday' },
      { ...ok, mode: 'random', day: '2026-12-08', seed: 12345 },
      { ...ok, mode: 'random', day: undefined, seed: 123 },
    ];
    for (const c of cases) expect((await post([c])).status).toBe(400);
    expect((await post({ not: 'array' })).status).toBe(400);
    expect((await post([ok, { ...ok, game: 'nope' }])).status).toBe(400);
    expect(db.query('SELECT COUNT(*) AS n FROM results').get()).toEqual({ n: 0 });
  });
  test('random result accepted; batch limit 200', async () => {
    const p = await player('Alex');
    const rnd = result(p.id, { mode: 'random', day: undefined, seed: 48213 });
    expect((await post([rnd])).status).toBe(200);
    const many = Array.from({ length: 201 }, (_, i) => result(p.id, { mode: 'random', day: undefined, seed: 10000 + i }));
    expect((await post(many)).status).toBe(400);
    const ok200 = Array.from({ length: 200 }, (_, i) => result(p.id, { mode: 'random', day: undefined, seed: 20000 + i }));
    expect((await post(ok200)).status).toBe(200);
  });
  test('body size cap', async () => {
    const big = JSON.stringify([{ pad: 'x'.repeat(200_000) }]);
    expect((await app.request('/api/results', { method: 'POST', body: big })).status).toBe(413);
  });
});

describe('board and streaks', () => {
  test('computeStreak maths', () => {
    const s = new Set(['2026-12-05', '2026-12-06', '2026-12-07']);
    expect(computeStreak(s, '2026-12-08')).toBe(3); // today not solved yet: count to yesterday
    s.add('2026-12-08');
    expect(computeStreak(s, '2026-12-08')).toBe(4);
    expect(computeStreak(new Set(['2026-12-05']), '2026-12-08')).toBe(0);
    expect(computeStreak(new Set(), '2026-12-08')).toBe(0);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  test('streak over days, unsolved results do not count, gaps break it', async () => {
    const p = await player('Alex');
    const mk = (day: string, over: Record<string, unknown> = {}) =>
      result(p.id, { day, seed: dailySeed('guess', day), completedAt: `${day}T12:00:00.000Z`, ...over });
    await post([mk('2026-12-04'), mk('2026-12-06'), mk('2026-12-07'), mk('2026-12-05', { solved: false })]);
    let b = await board('2026-12-08');
    expect(b.players[0].games.guess.streak).toBe(2); // 6,7 (5 unsolved breaks)
    expect(b.players[0].games.guess.daily).toBeNull();
    await post([mk('2026-12-08')]);
    b = await board('2026-12-08');
    expect(b.players[0].games.guess.streak).toBe(3);
    expect(b.players[0].games.guess.daily).toEqual({ solved: true, timeMs: 60000, moves: 4, hints: 0 });
    expect(b.players[0].games.sudoku.streak).toBe(0);
    b = await board('2026-12-07');
    expect(b.players[0].games.guess.streak).toBe(2);
  });
  test('shape lists every game; sandbox has summary; inProgress from progress rows', async () => {
    const p = await player('Alex');
    const t = '2026-12-08T10:00:00.000Z';
    const put = (key: string, payload: object) =>
      app.request(`/api/progress/${encodeURIComponent(key)}`, j({ player: p.id, payload, updatedAt: t }, 'PUT'));
    expect((await put('sudoku:daily:2026-12-08', { done: false, state: {} })).status).toBe(200);
    expect((await put('guess:daily:2026-12-08', { done: true })).status).toBe(200);
    expect((await put('alchemy:sandbox', { done: false, summary: '64/120' })).status).toBe(200);
    const b = await board('2026-12-08');
    expect(b.date).toBe('2026-12-08');
    expect(Object.keys(b.players[0].games).sort()).toEqual(['alchemy', 'crossword', 'guess', 'klondike', 'mystery', 'spider', 'sudoku', 'wordsearch']);
    expect(b.players[0].games.sudoku.inProgress).toBe(true);
    expect(b.players[0].games.guess.inProgress).toBe(false);
    expect(b.players[0].games.alchemy.summary).toBe('64/120');
    expect(b.players[0].games.alchemy.daily).toBeNull();
  });
  test('date validation', async () => {
    expect((await app.request('/api/board')).status).toBe(400);
    expect((await app.request('/api/board?date=2026-02-30')).status).toBe(400);
    expect((await app.request('/api/board?date=soon')).status).toBe(400);
  });
});

describe('progress', () => {
  const KEY = 'guess:daily:2026-12-08';
  const put = (player: string, key: string, payload: unknown, updatedAt: string) =>
    app.request(`/api/progress/${encodeURIComponent(key)}`, j({ player, payload, updatedAt }, 'PUT'));

  test('last-write-wins by updatedAt, returns the winner', async () => {
    const p = await player('Alex');
    let r = await put(p.id, KEY, { v: 1 }, '2026-12-08T10:00:00.000Z');
    expect(((await r.json()) as any).payload).toEqual({ v: 1 });
    r = await put(p.id, KEY, { v: 2 }, '2026-12-08T10:00:05.000Z');
    expect(((await r.json()) as any).payload).toEqual({ v: 2 });
    r = await put(p.id, KEY, { v: 'stale' }, '2026-12-08T10:00:01.000Z');
    const w = (await r.json()) as any;
    expect(w.payload).toEqual({ v: 2 });
    expect(w.updatedAt).toBe('2026-12-08T10:00:05.000Z');
    r = await put(p.id, KEY, { v: 'tie' }, '2026-12-08T10:00:05.000Z');
    expect(((await r.json()) as any).payload).toEqual({ v: 2 });
  });
  test('GET returns saved rows, scoped per player, with since', async () => {
    const a = await player('Alex');
    const b = await player('Sam');
    await put(a.id, KEY, { v: 1 }, '2026-12-08T10:00:00.000Z');
    clock += 5000;
    await put(a.id, 'guess:random:normal:48213', { v: 2 }, '2026-12-08T10:01:00.000Z');
    await put(b.id, KEY, { v: 'sam' }, '2026-12-08T10:00:00.000Z');
    const all = (await (await app.request(`/api/progress?player=${a.id}`)).json()) as any[];
    expect(all.map((x) => x.key).sort()).toEqual([KEY, 'guess:random:normal:48213'].sort());
    const since = (await (await app.request(`/api/progress?player=${a.id}&since=${all[0].receivedAt}`)).json()) as any[];
    expect(since.length).toBeGreaterThanOrEqual(1);
    expect(since.some((x) => x.key === 'guess:random:normal:48213')).toBe(true);
    const sam = (await (await app.request(`/api/progress?player=${b.id}`)).json()) as any[];
    expect(sam.length).toBe(1);
    expect(sam[0].payload).toEqual({ v: 'sam' });
  });
  test('validation: keys, player, body, size, future clock', async () => {
    const p = await player('Alex');
    const t = '2026-12-08T10:00:00.000Z';
    for (const key of ['nope:daily:2026-12-08', 'guess:daily:2026-99-99', 'guess:sandbox', 'alchemy:daily:2026-12-08', 'guess:random:fake:12345', 'guess:random:normal:1234', '../x', 'x'.repeat(100)]) {
      expect((await put(p.id, key, {}, t)).status).toBe(400);
    }
    expect((await put('unknownplayer', KEY, {}, t)).status).toBe(400);
    expect((await put(p.id, KEY, 'str', t)).status).toBe(400);
    expect((await put(p.id, KEY, {}, 'tomorrow')).status).toBe(400);
    expect((await put(p.id, KEY, {}, '2030-01-01T00:00:00.000Z')).status).toBe(400);
    expect((await put(p.id, KEY, { pad: 'x'.repeat(300_000) }, t)).status).toBe(413);
    expect((await put(p.id, 'alchemy:sandbox', { ok: 1 }, t)).status).toBe(200);
    expect((await app.request(`/api/progress?player=zzzzzz`)).status).toBe(400);
    expect((await app.request(`/api/progress?player=${p.id}&since=garbage`)).status).toBe(400);
  });
  test('prune drops old dated rows but keeps sandbox', async () => {
    const p = await player('Alex');
    await put(p.id, KEY, { v: 1 }, '2026-12-08T10:00:00.000Z');
    await put(p.id, 'alchemy:sandbox', { v: 1 }, '2026-12-08T10:00:00.000Z');
    expect(pruneProgress(db, 30, clock + 10 * 86_400_000)).toBe(0);
    expect(pruneProgress(db, 30, clock + 40 * 86_400_000)).toBe(1);
    expect((db.query('SELECT key FROM progress').all() as { key: string }[]).map((r) => r.key)).toEqual(['alchemy:sandbox']);
  });
});

describe('backup', () => {
  test('VACUUM INTO writes a consistent copy and overwrites', async () => {
    const p = await player('Alex');
    const out = `${process.env.TEMP ?? '/tmp'}/arcade-test-backup-${Date.now()}.sqlite`;
    backupTo(db, out);
    backupTo(db, out); // second run must not fail
    const copy = openDb(out);
    expect((copy.query('SELECT name FROM players').get() as { name: string }).name).toBe(p.name);
    copy.close();
    await Bun.file(out).delete();
  });
});

describe('static', () => {
  test('serves dist with SPA fallback and cache headers', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const dist = mkdtempSync(join(tmpdir(), 'arcade-dist-'));
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>x</title>');
    writeFileSync(join(dist, 'sw.js'), '//sw');
    writeFileSync(join(dist, 'assets', 'app-abc.js'), 'x'.repeat(2000));
    const a = createApp({ db, distDir: dist });
    let r = await a.request('/play/guess');
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-cache');
    expect(await r.text()).toContain('<title>');
    r = await a.request('/assets/app-abc.js', { headers: { 'accept-encoding': 'gzip' } });
    expect(r.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(r.headers.get('content-encoding')).toBe('gzip');
    r = await a.request('/sw.js');
    expect(r.headers.get('cache-control')).toBe('no-cache');
    expect((await a.request('/assets/missing.js')).status).toBe(404);
    expect(await (await a.request('/..%2f..%2fetc/passwd')).text()).toContain('<title>'); // never a file outside dist
    expect((await a.request('/..%2f..%2fpackage.json')).status).toBe(404);
    expect((await a.request('/api/unknown')).status).toBe(404);
    expect((await a.request('/healthz')).status).toBe(200);
  });
});
