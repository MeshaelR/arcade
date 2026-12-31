import { beforeEach, describe, expect, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import type { Hono } from 'hono';
import { dailySeed } from '../games/core/daily';
import { getMeta } from '../games/meta';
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

const D = '2026-12-08';
/** A valid daily save for `game` on `day`. */
const pl = (over: Record<string, unknown> = {}, game = 'guess', day = D) => ({
  state: { taps: 1 },
  elapsedMs: 1000,
  done: false,
  genVersion: 1,
  variant: getMeta(game)!.dailyVariant,
  seed: dailySeed(game, day),
  ...over,
});
const putRaw = (player: string, key: string, payload: unknown, updatedAt: string) =>
  app.request(`/api/progress/${encodeURIComponent(key)}`, j({ player, payload, updatedAt }, 'PUT'));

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
  test('one daily per player, game and day: a later genVersion or replay cannot replace the first', async () => {
    const p = await player('Alex');
    await post([result(p.id, { solved: false, timeMs: 5000, completedAt: '2026-12-08T10:00:00.000Z' })]);
    await post([result(p.id, { genVersion: 2, solved: true, timeMs: 2, completedAt: '2026-12-08T09:00:00.000Z' })]);
    await post([result(p.id, { genVersion: 3, solved: true, timeMs: 2, completedAt: '2026-12-08T08:00:00.000Z' })]);
    expect(db.query("SELECT COUNT(*) AS n FROM results WHERE mode = 'daily'").get()).toEqual({ n: 1 });
    const g = (await board(D)).players[0].games.guess;
    expect(g.daily.solved).toBe(false);
    expect(g.daily.timeMs).toBe(5000);
    expect(g.streak).toBe(0); // played and failed today: the flame is out
  });
  test('random results are capped per player (oldest dropped)', async () => {
    const p = await player('Alex');
    const mk = (i: number) => result(p.id, { mode: 'random', day: undefined, seed: 10000 + (i % 90000), genVersion: 1 + Math.floor(i / 90000) });
    for (let i = 0; i < 3; i++) await post(Array.from({ length: 200 }, (_, k) => mk(i * 200 + k)));
    expect(db.query("SELECT COUNT(*) AS n FROM results WHERE mode = 'random'").get()).toEqual({ n: 600 });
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
      { ...ok, completedAt: 'yesterday' },
      { ...ok, mode: 'random', day: '2026-12-08', seed: 12345 },
      { ...ok, mode: 'random', day: undefined, seed: 123 },
    ];
    for (const c of cases) expect((await post([c])).status).toBe(400);
    expect((await post({ not: 'array' })).status).toBe(400);
    expect((await post([ok, { ...ok, game: 'nope' }])).status).toBe(400);
    expect((await post([{ ...ok, variant: 'hard' }])).status).toBe(400); // a daily is played in its daily variant
    expect((await post([{ ...ok, genVersion: 5000 }])).status).toBe(400);
    expect((await post([{ ...ok, day: '2031-01-01', seed: dailySeed('guess', '2031-01-01') }])).status).toBe(400); // far future
    const unknown = await post([{ ...ok, player: 'unknownplayer' }]);
    expect(unknown.status).toBe(409);
    expect(((await unknown.json()) as any).code).toBe('unknown_player');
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
    expect(computeStreak(s, '2026-12-08', true)).toBe(0); // played today and failed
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
    expect((await put('sudoku:daily:2026-12-08', pl({}, 'sudoku'))).status).toBe(200);
    expect((await put('guess:daily:2026-12-08', pl({ done: true }))).status).toBe(200);
    expect((await put('alchemy:sandbox', pl({ summary: '64/120', seed: 0, variant: 'sandbox' }, 'alchemy'))).status).toBe(200);
    const b = await board('2026-12-08');
    expect(b.date).toBe('2026-12-08');
    expect(Object.keys(b.players[0].games).sort()).toEqual(['alchemy', 'cove', 'crossword', 'demo', 'guess', 'kindlewood', 'klondike', 'mystery', 'spider', 'sudoku', 'wordsearch']);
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
  const put = putRaw;
  const T = (sec: number) => `2026-12-08T10:00:${String(sec).padStart(2, '0')}.000Z`;

  test('last-write-wins by updatedAt, returns the winner', async () => {
    const p = await player('Alex');
    let r = await put(p.id, KEY, pl({ state: 1 }), T(0));
    expect(((await r.json()) as any).payload.state).toBe(1);
    r = await put(p.id, KEY, pl({ state: 2 }), T(5));
    expect(((await r.json()) as any).payload.state).toBe(2);
    r = await put(p.id, KEY, pl({ state: 'stale' }), T(1));
    const w = (await r.json()) as any;
    expect(w.payload.state).toBe(2);
    expect(w.updatedAt).toBe(T(5));
    r = await put(p.id, KEY, pl({ state: 'tie' }), T(5));
    expect(((await r.json()) as any).payload.state).toBe(2);
    // a tie with a larger elapsedMs lands (timer-only saves)
    r = await put(p.id, KEY, pl({ state: 'tie-later', elapsedMs: 9000 }), T(5));
    expect(((await r.json()) as any).payload.state).toBe('tie-later');
  });
  test('a finished save is never replaced by an unfinished one, whatever the clocks say', async () => {
    const p = await player('Alex');
    await put(p.id, KEY, pl({ done: true, state: 'done' }), T(1));
    const r = await put(p.id, KEY, pl({ done: false, state: 'replay', elapsedMs: 99999 }), T(30));
    const w = (await r.json()) as any;
    expect(w.payload.state).toBe('done');
    expect(w.payload.done).toBe(true);
    // a different genVersion (the game was reissued) is not held back
    const r2 = await put(p.id, KEY, pl({ done: false, genVersion: 2, state: 'v2' }), T(31));
    expect(((await r2.json()) as any).payload.state).toBe('v2');
  });
  test('GET returns saved rows, scoped per player, with since, and pages', async () => {
    const a = await player('Alex');
    const b = await player('Sam');
    await put(a.id, KEY, pl({ state: 1 }), T(0));
    clock += 5000;
    await put(a.id, 'guess:random:normal:48213', pl({ state: 2, seed: 48213 }), T(10));
    await put(b.id, KEY, pl({ state: 'sam' }), T(0));
    const all = (await (await app.request(`/api/progress?player=${a.id}`)).json()) as any[];
    expect(all.map((x) => x.key).sort()).toEqual([KEY, 'guess:random:normal:48213'].sort());
    const since = (await (await app.request(`/api/progress?player=${a.id}&since=${all[0].receivedAt}`)).json()) as any[];
    expect(since.some((x) => x.key === 'guess:random:normal:48213')).toBe(true);
    const sam = (await (await app.request(`/api/progress?player=${b.id}`)).json()) as any[];
    expect(sam.length).toBe(1);
    expect(sam[0].payload.state).toBe('sam');
    // more than one page: ordered by receivedAt so a cursor walk sees every row
    for (let i = 0; i < 250; i++) {
      clock += 1;
      await put(a.id, `guess:random:normal:${20000 + i}`, pl({ seed: 20000 + i }), T(20));
    }
    const page1 = (await (await app.request(`/api/progress?player=${a.id}`)).json()) as any[];
    expect(page1.length).toBe(200);
    const page2 = (await (await app.request(`/api/progress?player=${a.id}&since=${page1[199].receivedAt}`)).json()) as any[];
    const keys = new Set([...page1, ...page2].map((x) => x.key));
    expect(keys.size).toBe(252);
  });
  test('validation: keys, player, body, size, future clock', async () => {
    const p = await player('Alex');
    for (const key of ['nope:daily:2026-12-08', 'guess:daily:2026-99-99', 'guess:sandbox', 'alchemy:daily:2026-12-08', 'guess:random:fake:12345', 'guess:random:normal:1234', '../x', 'x'.repeat(100)]) {
      expect((await put(p.id, key, pl(), T(0))).status).toBe(400);
    }
    const unknown = await put('unknownplayer', KEY, pl(), T(0));
    expect(unknown.status).toBe(409);
    expect(((await unknown.json()) as any).code).toBe('unknown_player');
    expect((await app.request('/api/progress?player=zzzzzz')).status).toBe(409);
    expect((await put(p.id, KEY, 'str', T(0))).status).toBe(400);
    expect((await put(p.id, KEY, pl(), 'tomorrow')).status).toBe(400);
    expect((await put(p.id, KEY, pl(), '2030-01-01T00:00:00.000Z')).status).toBe(400);
    expect((await put(p.id, KEY, pl({ pad: 'x'.repeat(2000) }), T(0))).status).toBe(400); // unknown field
    expect((await put(p.id, KEY, pl({ state: 'x'.repeat(70_000) }), T(0))).status).toBe(413); // dated saves: 64 KB
    expect((await put(p.id, KEY, pl({ state: 'x'.repeat(300_000) }), T(0))).status).toBe(413);
    expect((await app.request(`/api/progress?player=${p.id}&since=garbage`)).status).toBe(400);
  });
  test('payload shape is strict and must match the key', async () => {
    const p = await player('Alex');
    const bad: Record<string, unknown>[] = [
      { elapsedMs: -1 },
      { elapsedMs: 1.5 },
      { done: 'yes' },
      { genVersion: 0 },
      { genVersion: 999_999 },
      { variant: 'impossible' },
      { variant: 'hard' }, // a daily uses its daily variant
      { seed: 123 }, // not this day's seed
      { seed: -1 },
      { summary: 'x'.repeat(41) },
      { summary: 5 },
      { solved: 'maybe' },
    ];
    for (const o of bad) expect((await put(p.id, KEY, pl(o), T(0))).status).toBe(400);
    const noState: any = pl();
    delete noState.state;
    expect((await put(p.id, KEY, noState, T(0))).status).toBe(400);
    expect((await put(p.id, 'guess:random:normal:48213', pl({ seed: 11111 }), T(0))).status).toBe(400); // key and payload disagree
    expect((await put(p.id, KEY, pl({ state: null, summary: 'ok' }), T(0))).status).toBe(200);
    // 100,000-deep nesting is a 400 (or 413), never a 500
    const deep = '['.repeat(100_000) + ']'.repeat(100_000);
    const r = await app.request(`/api/progress/${encodeURIComponent(KEY)}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: `{"player":"${p.id}","updatedAt":"${T(0)}","payload":{"state":${deep}}}`,
    });
    expect(r.status).toBeLessThan(500);
  });
  test('the board never serves a long summary', async () => {
    const p = await player('Alex');
    expect((await put(p.id, 'alchemy:sandbox', pl({ summary: 'x'.repeat(200_000), seed: 0, variant: 'sandbox' }, 'alchemy'), T(0))).status).toBe(400);
    expect((await put(p.id, 'alchemy:sandbox', pl({ summary: '12/120', seed: 0, variant: 'sandbox' }, 'alchemy'), T(0))).status).toBe(200);
    const text = await (await app.request(`/api/board?date=${D}`)).text();
    expect(text.length).toBeLessThan(5000);
  });
  test('dated saves: day window and a per-player row cap; sandbox is exempt', async () => {
    const p = await player('Alex');
    expect((await put(p.id, 'guess:daily:9999-12-31', pl({ seed: dailySeed('guess', '9999-12-31') }), T(0))).status).toBe(400);
    expect((await put(p.id, 'guess:daily:2020-01-01', pl({ seed: dailySeed('guess', '2020-01-01') }), T(0))).status).toBe(400);
    expect((await put(p.id, 'guess:daily:2026-12-10', pl({ seed: dailySeed('guess', '2026-12-10') }), T(0))).status).toBe(200);
    expect((await put(p.id, 'alchemy:sandbox', pl({ seed: 0, variant: 'sandbox' }, 'alchemy'), T(0))).status).toBe(200);
    for (let i = 0; i < 320; i++) {
      clock += 1;
      await put(p.id, `guess:random:normal:${30000 + i}`, pl({ seed: 30000 + i }), T(1));
    }
    const rows = db.query("SELECT COUNT(*) AS n FROM progress WHERE player = ? AND key NOT LIKE '%:sandbox'").get(p.id) as { n: number };
    expect(rows.n).toBe(300);
    const sb = db.query("SELECT COUNT(*) AS n FROM progress WHERE key LIKE '%:sandbox'").get() as { n: number };
    expect(sb.n).toBe(1);
    // the newest survive
    expect(db.query('SELECT 1 FROM progress WHERE key = ?').get('guess:random:normal:30319')).toBeTruthy();
    expect(db.query('SELECT 1 FROM progress WHERE key = ?').get('guess:random:normal:30000')).toBeFalsy();
  });
  test('prune drops old dated rows but keeps sandbox', async () => {
    const p = await player('Alex');
    await put(p.id, KEY, pl(), T(0));
    await put(p.id, 'alchemy:sandbox', pl({ seed: 0, variant: 'sandbox' }, 'alchemy'), T(0));
    expect(pruneProgress(db, 30, clock + 10 * 86_400_000)).toBe(0);
    expect(pruneProgress(db, 30, clock + 40 * 86_400_000)).toBe(1);
    expect((db.query('SELECT key FROM progress').all() as { key: string }[]).map((r) => r.key)).toEqual(['alchemy:sandbox']);
  });
});

describe('players: re-registering a profile after the database was lost', () => {
  test('POST with a valid id re-creates the profile under that id; bad or taken ids are refused', async () => {
    const r = await app.request('/api/players', j({ name: 'Alex', id: 'abcde12345' }));
    expect(await r.json()).toEqual({ id: 'abcde12345', name: 'Alex' });
    expect(await (await app.request('/api/players', j({ name: 'alex', id: 'zzzzz99999' }))).json()).toEqual({ id: 'abcde12345', name: 'Alex' });
    expect((await app.request('/api/players', j({ name: 'Sam', id: 'abcde12345' }))).status).toBe(409);
    expect((await app.request('/api/players', j({ name: 'Sam', id: 'BAD!' }))).status).toBe(400);
  });
});

describe('migration', () => {
  test('an older database gains the progress columns and the one-daily index; duplicate dailies collapse to the first', async () => {
    const { Database } = await import('bun:sqlite');
    const path = `${process.env.TEMP ?? '/tmp'}/arcade-old-${Date.now()}.sqlite`;
    const old = new Database(path, { create: true });
    old.run('CREATE TABLE progress(player TEXT NOT NULL, key TEXT NOT NULL, payload_json TEXT NOT NULL, updated_at TEXT NOT NULL, received_at TEXT NOT NULL, PRIMARY KEY(player, key))');
    old.run(`CREATE TABLE results(id TEXT PRIMARY KEY, player TEXT NOT NULL, game TEXT NOT NULL, mode TEXT NOT NULL, variant TEXT NOT NULL, seed INTEGER NOT NULL, gen_version INTEGER NOT NULL, day TEXT, solved INTEGER NOT NULL, time_ms INTEGER NOT NULL, moves INTEGER NOT NULL, hints INTEGER NOT NULL, completed_at TEXT NOT NULL, received_at TEXT NOT NULL, UNIQUE(player, game, mode, variant, seed, gen_version))`);
    old.run("INSERT INTO progress VALUES ('p1','alchemy:sandbox','{\"done\":true,\"summary\":\"3/9\"}','2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z')");
    for (const [id, gv] of [['r1', 1], ['r2', 2]] as const) {
      old.run('INSERT INTO results VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [id, 'p1', 'guess', 'daily', 'normal', 5, gv, '2026-12-01', 1, 1, 1, 0, 'x', 'y']);
    }
    old.close();
    const db2 = openDb(path);
    expect(db2.query('SELECT done, summary FROM progress').get()).toEqual({ done: 1, summary: '3/9' });
    expect(db2.query('SELECT id FROM results').all()).toEqual([{ id: 'r1' }]);
    db2.close();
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
    // a failed backup leaves the previous copy in place and no .tmp behind
    const closed = openDb(':memory:');
    closed.close();
    expect(() => backupTo(closed, out)).toThrow();
    expect(await Bun.file(out).exists()).toBe(true);
    expect(await Bun.file(`${out}.tmp`).exists()).toBe(false);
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
