import type { Database } from 'bun:sqlite';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { incomingWins } from '../games/core/merge';
import { ALL_GAME_META } from '../games/meta';
import {
  MAX_DATED_PROGRESS_BYTES,
  MAX_DATED_SAVES_PER_PLAYER,
  MAX_PLAYERS,
  MAX_PROGRESS_BYTES,
  MAX_RANDOM_RESULTS_PER_PLAYER,
  MAX_RESULTS_BATCH,
  MAX_RESULTS_BYTES,
  isDay,
  normalizeName,
  parseProgressBody,
  parseProgressKey,
  parseResult,
} from './validate';
import type { ResultIn } from './validate';
import { staticHandler } from './static';

export interface AppOptions {
  db: Database;
  distDir?: string;
  now?: () => number;
  /** Default 12. Only tests raise it (the e2e suite shares one database across many throw-away players). */
  maxPlayers?: number;
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "media-src 'self' blob:", // Kindlewood plays its music from a blob (see its Game.svelte)
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function randomId(len = 10): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let s = '';
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return s;
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Consecutive solved days ending at `date`, or at the day before if `date` itself is not played yet.
 * A daily that was played and failed (`failedToday`) ends the streak at once.
 */
export function computeStreak(solvedDays: ReadonlySet<string>, date: string, failedToday = false): number {
  if (failedToday) return 0;
  let d = solvedDays.has(date) ? date : addDays(date, -1);
  let n = 0;
  while (solvedDays.has(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

async function readJson(c: Context, maxBytes: number): Promise<{ ok: true; value: unknown } | { ok: false; res: Response }> {
  const fail = (status: 400 | 413, error: string) => ({
    ok: false as const,
    res: c.json({ error, code: status === 413 ? 'too_large' : 'invalid' }, status),
  });
  const len = Number(c.req.header('content-length') ?? '0');
  if (len > maxBytes) return fail(413, 'body too large');
  let text: string;
  try {
    text = await c.req.text();
  } catch {
    return fail(400, 'unreadable body');
  }
  if (text.length > maxBytes) return fail(413, 'body too large');
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return fail(400, 'invalid JSON');
  }
}

interface SaveRow {
  key: string;
  payload_json: string;
  updated_at: string;
  received_at: string;
}
const PAGE = 200;

/**
 * A 400 that names its reason: this server refusing this exact payload. The client keeps such a row for good
 * (`invalid`, `too_large`) and retries anything else, so a 404/401/403 from a proxy in front of the API never strands a result.
 */
const invalid = (c: Context, error: string) => c.json({ error, code: 'invalid' }, 400);

/** 409 + code: the client re-registers the profile (same id) and re-sends instead of dropping anything. */
const unknownPlayer = (c: Context, prefix = '') => c.json({ error: `${prefix}unknown player`, code: 'unknown_player' }, 409);

export function createApp(opts: AppOptions): Hono {
  const { db } = opts;
  const now = opts.now ?? Date.now;
  const maxPlayers = opts.maxPlayers ?? MAX_PLAYERS;
  const app = new Hono();

  app.use('*', async (c, next) => {
    await next();
    const h = c.res.headers;
    h.set('x-content-type-options', 'nosniff');
    h.set('referrer-policy', 'no-referrer');
    h.set('content-security-policy', CSP);
    h.set('permissions-policy', 'camera=(), microphone=(), geolocation=()');
    h.set('cross-origin-opener-policy', 'same-origin');
    if (c.req.path.startsWith('/api/') || c.req.path === '/healthz') h.set('cache-control', 'no-store');
  });

  const playerExists = db.query<{ n: number }, [string]>('SELECT COUNT(*) AS n FROM players WHERE id = ?');
  const hasPlayer = (id: string) => (playerExists.get(id)?.n ?? 0) > 0;

  app.get('/healthz', (c) => {
    try {
      db.query('SELECT 1').get();
      return c.json({ ok: true });
    } catch {
      return c.json({ ok: false }, 503);
    }
  });

  // ---- players ----
  app.get('/api/players', (c) =>
    c.json(db.query<{ id: string; name: string }, []>('SELECT id, name FROM players ORDER BY created_at, name').all()),
  );

  const wasRemoved = db.query<{ id: string }, [string]>('SELECT id FROM removed_players WHERE id = ?');

  app.post('/api/players', async (c) => {
    const body = await readJson(c, 1024);
    if (!body.ok) return body.res;
    const raw = (typeof body.value === 'object' && body.value !== null ? body.value : {}) as Record<string, unknown>;
    const parsed = normalizeName(raw.name);
    if (!parsed.ok) return invalid(c, parsed.error);
    const { name, key } = parsed.value;
    // Optional id: a device whose server lost its database re-registers its profile under the id it already holds.
    if (raw.id !== undefined && (typeof raw.id !== 'string' || !/^[a-z0-9]{10}$/.test(raw.id))) return invalid(c, 'bad id');
    // A removed profile stays removed: a phone that still holds it must not bring it back by re-registering.
    if (typeof raw.id === 'string' && wasRemoved.get(raw.id)) return c.json({ error: 'this profile was removed', code: 'removed' }, 410);
    const existing = db.query<{ id: string; name: string }, [string]>('SELECT id, name FROM players WHERE name_key = ?').get(key);
    if (existing) return c.json(existing);
    if (typeof raw.id === 'string' && hasPlayer(raw.id)) return c.json({ error: 'id taken' }, 409);
    const count = db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM players').get()?.n ?? 0;
    if (count >= maxPlayers) return c.json({ error: `at most ${maxPlayers} players` }, 409);
    const id = typeof raw.id === 'string' ? raw.id : randomId();
    try {
      db.run('INSERT INTO players(id, name, name_key, created_at) VALUES (?,?,?,?)', [id, name, key, new Date(now()).toISOString()]);
    } catch {
      const again = db.query<{ id: string; name: string }, [string]>('SELECT id, name FROM players WHERE name_key = ?').get(key);
      if (again) return c.json(again);
      return c.json({ error: 'could not create player' }, 500);
    }
    return c.json({ id, name });
  });

  app.patch('/api/players/:id', async (c) => {
    const id = c.req.param('id');
    const body = await readJson(c, 1024);
    if (!body.ok) return body.res;
    const raw = (typeof body.value === 'object' && body.value !== null ? body.value : {}) as Record<string, unknown>;
    const parsed = normalizeName(raw.name);
    if (!parsed.ok) return invalid(c, parsed.error);
    if (!hasPlayer(id)) return c.json({ error: 'unknown player', code: 'unknown_player' }, 404);
    const { name, key } = parsed.value;
    const clash = db.query<{ id: string }, [string, string]>('SELECT id FROM players WHERE name_key = ? AND id <> ?').get(key, id);
    if (clash) return c.json({ error: 'that name is taken', code: 'name_taken' }, 409);
    db.run('UPDATE players SET name = ?, name_key = ? WHERE id = ?', [name, key, id]);
    return c.json({ id, name });
  });

  // Removes the profile with its saves and results (a typo, a guest). Tombstoned, so a device that still holds the id cannot resurrect it.
  app.delete('/api/players/:id', (c) => {
    const id = c.req.param('id');
    if (!/^[a-z0-9]{4,32}$/.test(id)) return invalid(c, 'bad id');
    if (!hasPlayer(id)) return c.json({ error: 'unknown player', code: 'unknown_player' }, 404);
    db.transaction(() => {
      db.run('DELETE FROM progress WHERE player = ?', [id]);
      db.run('DELETE FROM results WHERE player = ?', [id]);
      db.run('DELETE FROM players WHERE id = ?', [id]);
      db.run('INSERT OR IGNORE INTO removed_players(id, removed_at) VALUES (?,?)', [id, new Date(now()).toISOString()]);
    })();
    return c.json({ ok: true });
  });

  // ---- results ----
  const insertResult = db.query(
    `INSERT OR IGNORE INTO results(id, player, game, mode, variant, seed, gen_version, day, solved, time_ms, moves, hints, completed_at, received_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  );
  const countRandom = db.query<{ n: number }, [string]>("SELECT COUNT(*) AS n FROM results WHERE player = ? AND mode = 'random'");
  const trimRandom = db.query("DELETE FROM results WHERE rowid IN (SELECT rowid FROM results WHERE player = ? AND mode = 'random' ORDER BY rowid LIMIT ?)");
  app.post('/api/results', async (c) => {
    const body = await readJson(c, MAX_RESULTS_BYTES);
    if (!body.ok) return body.res;
    const raw = body.value;
    if (!Array.isArray(raw)) return invalid(c, 'body must be an array');
    if (raw.length > MAX_RESULTS_BATCH) return invalid(c, `at most ${MAX_RESULTS_BATCH} results per request`);
    const items: ResultIn[] = [];
    for (let i = 0; i < raw.length; i++) {
      const p = parseResult(raw[i], now());
      if (!p.ok) return invalid(c, `result ${i}: ${p.error}`);
      if (!hasPlayer(p.value.player)) return unknownPlayer(c, `result ${i}: `);
      items.push(p.value);
    }
    const received = new Date(now()).toISOString();
    db.transaction(() => {
      for (const r of items) {
        insertResult.run(r.id, r.player, r.game, r.mode, r.variant, r.seed, r.genVersion, r.day, r.solved ? 1 : 0, r.timeMs, r.moves, r.hints, r.completedAt, received);
      }
      // Random results are capped per player: the oldest go first.
      const players = new Set(items.map((r) => r.player));
      for (const pl of players) {
        const n = countRandom.get(pl)?.n ?? 0;
        if (n > MAX_RANDOM_RESULTS_PER_PLAYER) trimRandom.run(pl, n - MAX_RANDOM_RESULTS_PER_PLAYER);
      }
    })();
    // Every well-formed item is "accepted": a duplicate means the first result already counts, so the client may drop it.
    return c.json({ accepted: items.map((r) => r.id) });
  });

  // ---- board ----
  app.get('/api/board', (c) => {
    const date = c.req.query('date');
    if (!isDay(date)) return invalid(c, 'date must be YYYY-MM-DD');
    const players = db.query<{ id: string; name: string }, []>('SELECT id, name FROM players ORDER BY created_at, name').all();

    const today = new Map<string, { solved: boolean; timeMs: number; moves: number; hints: number }>();
    for (const r of db
      .query<{ player: string; game: string; solved: number; time_ms: number; moves: number; hints: number }, [string]>(
        // results_daily_once guarantees one row per player, game and day: the first received.
        "SELECT player, game, solved, time_ms, moves, hints FROM results WHERE mode = 'daily' AND day = ?",
      )
      .all(date)) {
      today.set(`${r.player}|${r.game}`, { solved: r.solved === 1, timeMs: r.time_ms, moves: r.moves, hints: r.hints });
    }

    const solvedDays = new Map<string, Set<string>>();
    for (const r of db
      .query<{ player: string; game: string; day: string }, [string, string]>(
        "SELECT DISTINCT player, game, day FROM results WHERE mode = 'daily' AND solved = 1 AND day <= ? AND day >= ?",
      )
      .all(date, addDays(date, -1100))) {
      const k = `${r.player}|${r.game}`;
      let s = solvedDays.get(k);
      if (!s) solvedDays.set(k, (s = new Set()));
      s.add(r.day);
    }

    const inProgress = new Set<string>();
    for (const r of db
      .query<{ player: string; key: string }, [string]>('SELECT player, key FROM progress WHERE done = 0 AND key LIKE ?')
      .all(`%:daily:${date}`)) {
      inProgress.add(`${r.player}|${r.key.split(':')[0]}`);
    }

    const summaries = new Map<string, string>();
    for (const r of db
      .query<{ player: string; key: string; summary: string }, []>("SELECT player, key, summary FROM progress WHERE key LIKE '%:sandbox' AND summary IS NOT NULL")
      .all()) {
      summaries.set(`${r.player}|${r.key.split(':')[0]}`, r.summary.slice(0, 40));
    }

    const out = players.map((pl) => {
      const games: Record<string, unknown> = {};
      for (const g of ALL_GAME_META) {
        const k = `${pl.id}|${g.id}`;
        if (g.kind === 'sandbox') {
          const summary = summaries.get(k);
          games[g.id] = { daily: null, inProgress: false, streak: 0, ...(summary !== undefined ? { summary } : {}) };
        } else {
          const daily = today.get(k) ?? null;
          games[g.id] = {
            daily,
            inProgress: daily === null && inProgress.has(k),
            streak: computeStreak(solvedDays.get(k) ?? new Set(), date, daily !== null && !daily.solved),
          };
        }
      }
      return { id: pl.id, name: pl.name, games };
    });
    return c.json({ date, players: out });
  });

  // ---- progress ----
  const latestReceived = db.query<{ m: string | null }, [string]>('SELECT MAX(received_at) AS m FROM progress WHERE player = ?');
  app.get('/api/progress', (c) => {
    const player = c.req.query('player') ?? '';
    if (!/^[a-z0-9]{4,32}$/.test(player)) return invalid(c, 'bad player');
    if (!hasPlayer(player)) return unknownPlayer(c);
    const since = c.req.query('since');
    if (since !== undefined && since !== '' && !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(since)) return invalid(c, 'bad since');
    // Pages of PAGE rows, oldest first; the client repeats from the last receivedAt until a short page comes back.
    const rows = db
      .query<SaveRow, [string, string, number]>(
        'SELECT key, payload_json, updated_at, received_at FROM progress WHERE player = ? AND received_at >= ? ORDER BY received_at, key LIMIT ?',
      )
      .all(player, since || '', PAGE);
    // The newest receivedAt this player has on the server. A device whose pull cursor is LATER than this knows the
    // server went back in time (restored from a backup) and sends everything again.
    c.header('x-arcade-latest', latestReceived.get(player)?.m ?? '');
    return c.json(rows.map(rowOut));
  });

  const selectSave = db.query<SaveRow, [string, string]>('SELECT key, payload_json, updated_at, received_at FROM progress WHERE player = ? AND key = ?');
  const countDated = db.query<{ n: number }, [string]>("SELECT COUNT(*) AS n FROM progress WHERE player = ? AND key NOT LIKE '%:sandbox'");
  const trimDated = db.query(
    "DELETE FROM progress WHERE rowid IN (SELECT rowid FROM progress WHERE player = ? AND key NOT LIKE '%:sandbox' ORDER BY received_at, key LIMIT ?)",
  );
  app.put('/api/progress/:key', async (c) => {
    const key = c.req.param('key');
    const pk = parseProgressKey(key);
    if (!pk) return invalid(c, 'bad key');
    const body = await readJson(c, MAX_PROGRESS_BYTES);
    if (!body.ok) return body.res;
    const p = parseProgressBody(body.value, pk, now());
    if (!p.ok) return invalid(c, p.error);
    const { player, payload, updatedAt } = p.value;
    if (!hasPlayer(player)) return unknownPlayer(c);
    let json: string;
    try {
      json = JSON.stringify(payload);
    } catch {
      return invalid(c, 'payload is not serialisable');
    }
    if (json.length > (pk.kind === 'sandbox' ? MAX_PROGRESS_BYTES : MAX_DATED_PROGRESS_BYTES)) return c.json({ error: 'payload too large', code: 'too_large' }, 413);
    const winner = db.transaction(() => {
      const cur = selectSave.get(player, key);
      if (cur) {
        let cp: { done?: unknown; genVersion?: unknown; elapsedMs?: unknown } = {};
        try {
          cp = JSON.parse(cur.payload_json) as typeof cp;
        } catch {
          /* corrupt stored row: any valid incoming save replaces it */
          cp = { genVersion: 0 };
        }
        const stored = { updatedAt: cur.updated_at, done: cp.done === true, genVersion: Number(cp.genVersion) || 0, elapsedMs: Number(cp.elapsedMs) || 0 };
        const incoming = { updatedAt, done: payload.done, genVersion: payload.genVersion, elapsedMs: payload.elapsedMs };
        if (!incomingWins(stored, incoming)) return cur;
      } else if (pk.kind !== 'sandbox') {
        // A new dated save: keep each player's dated rows bounded, oldest touched first.
        const n = countDated.get(player)?.n ?? 0;
        if (n >= MAX_DATED_SAVES_PER_PLAYER) trimDated.run(player, n - MAX_DATED_SAVES_PER_PLAYER + 1);
      }
      const received = new Date(now()).toISOString();
      db.run(
        `INSERT INTO progress(player, key, payload_json, updated_at, received_at, done, summary) VALUES (?,?,?,?,?,?,?)
         ON CONFLICT(player, key) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at, received_at = excluded.received_at,
           done = excluded.done, summary = excluded.summary`,
        [player, key, json, updatedAt, received, payload.done ? 1 : 0, payload.summary ?? null],
      );
      return { key, payload_json: json, updated_at: updatedAt, received_at: received } satisfies SaveRow;
    })();
    return c.json(rowOut(winner));
  });

  app.all('/api/*', (c) => c.json({ error: 'not found' }, 404));

  if (opts.distDir) {
    const serve = staticHandler(opts.distDir);
    app.get('*', (c) => serve(c.req.raw));
  }
  app.notFound((c) => c.json({ error: 'not found' }, 404));
  app.onError((e, c) => {
    console.error(e);
    return c.json({ error: 'internal error' }, 500);
  });
  return app;
}

function rowOut(r: SaveRow) {
  return { key: r.key, payload: JSON.parse(r.payload_json) as unknown, updatedAt: r.updated_at, receivedAt: r.received_at };
}
