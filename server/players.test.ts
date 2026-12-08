import { beforeEach, describe, expect, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import type { Hono } from 'hono';
import { dailySeed } from '../games/core/daily';
import { createApp } from './app';
import { openDb } from './db';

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
const post1 = (name: unknown) => app.request('/api/players', j({ name }));
async function player(name: string): Promise<{ id: string; name: string }> {
  const r = await post1(name);
  expect(r.status).toBe(200);
  return (await r.json()) as { id: string; name: string };
}
const D = '2026-12-08';
const save = (over: Record<string, unknown> = {}) => ({
  state: { taps: 1 },
  elapsedMs: 1000,
  done: false,
  genVersion: 1,
  variant: 'normal',
  seed: dailySeed('guess', D),
  ...over,
});
const putSave = (player: string, key: string, payload: unknown, updatedAt = '2026-12-08T10:00:00.000Z') =>
  app.request(`/api/progress/${encodeURIComponent(key)}`, j({ player, payload, updatedAt }, 'PUT'));
const result = (p: string, id: string) => ({
  id,
  player: p,
  game: 'guess',
  mode: 'daily',
  variant: 'normal',
  seed: dailySeed('guess', D),
  genVersion: 1,
  day: D,
  solved: true,
  timeMs: 60000,
  moves: 4,
  hints: 0,
  completedAt: '2026-12-08T14:00:00.000Z',
});

describe('profile names', () => {
  test('invisible and blank-looking names are refused', async () => {
    const bad = ['\u200b', '\u200b\u200b', '\u3164', '\u115f', 'Me\u200bsh', '\u202eMesh', 'Me\u2060sh', '...', '   -', '\u0301'];
    for (const name of bad) expect((await post1(name)).status, JSON.stringify(name)).toBe(400);
  });
  test('full-width and case variants land on the same profile; emoji and accents are fine', async () => {
    const a = await player('Mesh');
    const b = (await (await post1('\uff2d\uff45\uff53\uff48')).json()) as { id: string };
    expect(b.id).toBe(a.id);
    expect((await post1('\u{1F98A}')).status).toBe(200);
    expect((await post1('Zo\u00eb')).status).toBe(200);
    expect((await post1('Anne-Marie 2')).status).toBe(200);
  });
});

describe('removing and renaming a profile', () => {
  test('rename keeps the id and refuses a taken or invisible name', async () => {
    const a = await player('Alex');
    await player('Sam');
    const r = await app.request(`/api/players/${a.id}`, j({ name: 'Alexandra' }, 'PATCH'));
    expect(await r.json()).toEqual({ id: a.id, name: 'Alexandra' });
    expect(((await (await app.request('/api/players')).json()) as { name: string }[]).map((x) => x.name)).toEqual(['Alexandra', 'Sam']);
    expect((await app.request(`/api/players/${a.id}`, j({ name: ' sam ' }, 'PATCH'))).status).toBe(409);
    expect((await app.request(`/api/players/${a.id}`, j({ name: '\u200b' }, 'PATCH'))).status).toBe(400);
    expect((await app.request('/api/players/nobody1234', j({ name: 'X' }, 'PATCH'))).status).toBe(404);
    expect((await app.request(`/api/players/${a.id}`, j({ name: 'ALEXANDRA' }, 'PATCH'))).status).toBe(200); // its own name, another case
  });

  test('delete cascades to saves and results, frees the name, and a device holding the id cannot bring it back', async () => {
    const a = await player('Typo');
    const keep = await player('Keep');
    expect((await app.request('/api/results', j([result(a.id, 'result-typo-1'), result(keep.id, 'result-keep-1')]))).status).toBe(200);
    await putSave(a.id, `guess:daily:${D}`, save());
    expect((await app.request(`/api/players/${a.id}`, { method: 'DELETE' })).status).toBe(200);
    expect(db.query('SELECT COUNT(*) AS n FROM results WHERE player = ?').get(a.id)).toEqual({ n: 0 });
    expect(db.query('SELECT COUNT(*) AS n FROM progress WHERE player = ?').get(a.id)).toEqual({ n: 0 });
    expect(db.query('SELECT COUNT(*) AS n FROM results WHERE player = ?').get(keep.id)).toEqual({ n: 1 });
    const board = (await (await app.request(`/api/board?date=${D}`)).json()) as { players: { name: string }[] };
    expect(board.players.map((x) => x.name)).toEqual(['Keep']);
    expect((await app.request(`/api/players/${a.id}`, { method: 'DELETE' })).status).toBe(404);
    // the phone that still holds the id is told so, instead of re-registering it with its old results
    const back = await app.request('/api/players', j({ name: 'Typo', id: a.id }));
    expect(back.status).toBe(410);
    expect(((await back.json()) as { code: string }).code).toBe('removed');
    // its saves are refused as an unknown player, which is what sends the phone to that re-register
    expect((await putSave(a.id, `guess:daily:${D}`, save())).status).toBe(409);
    // the name is free again, under a new id
    expect((await player('Typo')).id).not.toBe(a.id);
  });

  test('a freed slot lets a thirteenth name in', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) ids.push((await player(`Name ${i}`)).id);
    expect((await post1('One too many')).status).toBe(409);
    await app.request(`/api/players/${ids[0]}`, { method: 'DELETE' });
    expect((await post1('One too many')).status).toBe(200);
  });
});

describe('api errors say whether they are final', () => {
  test('refusing a payload carries a code; a plain 404 does not look final', async () => {
    const p = await player('Alex');
    let r = await app.request('/api/results', j([{ nonsense: true }]));
    expect(r.status).toBe(400);
    expect(((await r.json()) as { code: string }).code).toBe('invalid');
    r = await putSave(p.id, `guess:daily:${D}`, save({ state: 'x'.repeat(70_000) }));
    expect(r.status).toBe(413);
    expect(((await r.json()) as { code: string }).code).toBe('too_large');
    r = await app.request(`/api/progress/guess:daily:${D}`, { method: 'PUT', body: '{nope', headers: { 'content-type': 'application/json' } });
    expect(((await r.json()) as { code: string }).code).toBe('invalid');
    r = await app.request('/api/nothing-here');
    expect(r.status).toBe(404);
    expect(((await r.json()) as { code?: string }).code).toBeUndefined();
  });
});

describe('restore detection', () => {
  test('GET /api/progress reports the newest receivedAt the server holds for the player', async () => {
    const p = await player('Alex');
    let r = await app.request(`/api/progress?player=${p.id}`);
    expect(r.headers.get('x-arcade-latest')).toBe('');
    await putSave(p.id, `guess:daily:${D}`, save());
    r = await app.request(`/api/progress?player=${p.id}`);
    expect(r.headers.get('x-arcade-latest')).toBe(new Date(clock).toISOString());
    clock += 5000;
    await putSave(p.id, 'guess:random:normal:12345', save({ seed: 12345 }), '2026-12-08T10:00:01.000Z');
    r = await app.request(`/api/progress?player=${p.id}`);
    expect(r.headers.get('x-arcade-latest')).toBe(new Date(clock).toISOString());
  });
});

describe('genVersion skew', () => {
  test('a device on an older build cannot overwrite or reopen a save written by a newer one', async () => {
    const p = await player('Alex');
    const key = `guess:daily:${D}`;
    await putSave(p.id, key, save({ done: true, genVersion: 2, state: 'finished-v2' }), '2026-12-08T10:00:01.000Z');
    // the phone still on build 1 discarded the save it cannot read and made one move, later by its clock
    const r = await putSave(p.id, key, save({ genVersion: 1, state: 'old-build-move' }), '2026-12-08T10:00:40.000Z');
    const w = (await r.json()) as { payload: { state: string; done: boolean; genVersion: number } };
    expect(w.payload.state).toBe('finished-v2');
    expect(w.payload.done).toBe(true);
    expect(w.payload.genVersion).toBe(2);
  });
});
