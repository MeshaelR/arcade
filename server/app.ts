import type { Database } from 'bun:sqlite';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { GAME_META } from '../games/meta';
import {
  MAX_PLAYERS,
  MAX_PROGRESS_BYTES,
  MAX_RESULTS_BATCH,
  MAX_RESULTS_BYTES,
  isDay,
  isProgressKey,
  normalizeName,
  parseProgressBody,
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

/** Consecutive solved days ending at `date`, or at the day before if `date` itself is not solved yet. */
export function computeStreak(solvedDays: ReadonlySet<string>, date: string): number {
  let d = solvedDays.has(date) ? date : addDays(date, -1);
  let n = 0;
  while (solvedDays.has(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

async function readJson(c: Context, maxBytes: number): Promise<{ ok: true; value: unknown } | { ok: false; res: Response }> {
  const fail = (status: 400 | 413, error: string) => ({ ok: false as const, res: c.json({ error }, status) });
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

  app.post('/api/players', async (c) => {
    const body = await readJson(c, 1024);
    if (!body.ok) return body.res;
    const raw = body.value;
    const parsed = normalizeName(typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>).name : undefined);
    if (!parsed.ok) return c.json({ error: parsed.error }, 400);
    const { name, key } = parsed.value;
    const existing = db.query<{ id: string; name: string }, [string]>('SELECT id, name FROM players WHERE name_key = ?').get(key);
    if (existing) return c.json(existing);
    const count = db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM players').get()?.n ?? 0;
    if (count >= maxPlayers) return c.json({ error: `at most ${maxPlayers} players` }, 409);
    const id = randomId();
    try {
      db.run('INSERT INTO players(id, name, name_key, created_at) VALUES (?,?,?,?)', [id, name, key, new Date(now()).toISOString()]);
    } catch {
      const again = db.query<{ id: string; name: string }, [string]>('SELECT id, name FROM players WHERE name_key = ?').get(key);
      if (again) return c.json(again);
      return c.json({ error: 'could not create player' }, 500);
    }
    return c.json({ id, name });
  });

  // ---- results ----
  const insertResult = db.query(
    `INSERT OR IGNORE INTO results(id, player, game, mode, variant, seed, gen_version, day, solved, time_ms, moves, hints, completed_at, received_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  );
  app.post('/api/results', async (c) => {
    const body = await readJson(c, MAX_RESULTS_BYTES);
    if (!body.ok) return body.res;
    const raw = body.value;
    if (!Array.isArray(raw)) return c.json({ error: 'body must be an array' }, 400);
    if (raw.length > MAX_RESULTS_BATCH) return c.json({ error: `at most ${MAX_RESULTS_BATCH} results per request` }, 400);
    const items: ResultIn[] = [];
    for (let i = 0; i < raw.length; i++) {
      const p = parseResult(raw[i]);
      if (!p.ok) return c.json({ error: `result ${i}: ${p.error}` }, 400);
      if (!hasPlayer(p.value.player)) return c.json({ error: `result ${i}: unknown player` }, 400);
      items.push(p.value);
    }
    const received = new Date(now()).toISOString();
    db.transaction(() => {
      for (const r of items) {
        insertResult.run(r.id, r.player, r.game, r.mode, r.variant, r.seed, r.genVersion, r.day, r.solved ? 1 : 0, r.timeMs, r.moves, r.hints, r.completedAt, received);
      }
    })();
    // Every well-formed item is "accepted": a duplicate means the first result already counts, so the client may drop it.
    return c.json({ accepted: items.map((r) => r.id) });
  });

  // ---- board ----
  app.get('/api/board', (c) => {
    const date = c.req.query('date');
    if (!isDay(date)) return c.json({ error: 'date must be YYYY-MM-DD' }, 400);
    const players = db.query<{ id: string; name: string }, []>('SELECT id, name FROM players ORDER BY created_at, name').all();

    const today = new Map<string, { solved: boolean; timeMs: number; moves: number; hints: number }>();
    for (const r of db
      .query<{ player: string; game: string; solved: number; time_ms: number; moves: number; hints: number }, [string]>(
        "SELECT player, game, solved, time_ms, moves, hints FROM results WHERE mode = 'daily' AND day = ? ORDER BY completed_at DESC, id DESC",
      )
      .all(date)) {
      // ORDER DESC + overwrite => earliest completed row wins.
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
      .query<{ player: string; key: string; payload_json: string }, [string]>('SELECT player, key, payload_json FROM progress WHERE key LIKE ?')
      .all(`%:daily:${date}`)) {
      try {
        const p = JSON.parse(r.payload_json) as { done?: unknown };
        if (p.done !== true) inProgress.add(`${r.player}|${r.key.split(':')[0]}`);
      } catch {
        /* ignore corrupt row */
      }
    }

    const summaries = new Map<string, string>();
    for (const r of db
      .query<{ player: string; key: string; payload_json: string }, []>("SELECT player, key, payload_json FROM progress WHERE key LIKE '%:sandbox'")
      .all()) {
      try {
        const p = JSON.parse(r.payload_json) as { summary?: unknown };
        if (typeof p.summary === 'string') summaries.set(`${r.player}|${r.key.split(':')[0]}`, p.summary);
      } catch {
        /* ignore */
      }
    }

    const out = players.map((pl) => {
      const games: Record<string, unknown> = {};
      for (const g of GAME_META) {
        const k = `${pl.id}|${g.id}`;
        if (g.kind === 'sandbox') {
          const summary = summaries.get(k);
          games[g.id] = { daily: null, inProgress: false, streak: 0, ...(summary !== undefined ? { summary } : {}) };
        } else {
          const daily = today.get(k) ?? null;
          games[g.id] = {
            daily,
            inProgress: daily === null && inProgress.has(k),
            streak: computeStreak(solvedDays.get(k) ?? new Set(), date),
          };
        }
      }
      return { id: pl.id, name: pl.name, games };
    });
    return c.json({ date, players: out });
  });

  // ---- progress ----
  app.get('/api/progress', (c) => {
    const player = c.req.query('player') ?? '';
    if (!/^[a-z0-9]{4,32}$/.test(player) || !hasPlayer(player)) return c.json({ error: 'unknown player' }, 400);
    const since = c.req.query('since');
    if (since !== undefined && since !== '' && !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(since)) return c.json({ error: 'bad since' }, 400);
    const rows = since
      ? db
          .query<SaveRow, [string, string]>('SELECT key, payload_json, updated_at, received_at FROM progress WHERE player = ? AND received_at >= ? ORDER BY received_at')
          .all(player, since)
      : db.query<SaveRow, [string]>('SELECT key, payload_json, updated_at, received_at FROM progress WHERE player = ? ORDER BY received_at').all(player);
    return c.json(rows.map(rowOut));
  });

  const selectSave = db.query<SaveRow, [string, string]>('SELECT key, payload_json, updated_at, received_at FROM progress WHERE player = ? AND key = ?');
  app.put('/api/progress/:key', async (c) => {
    const key = c.req.param('key');
    if (!isProgressKey(key)) return c.json({ error: 'bad key' }, 400);
    const body = await readJson(c, MAX_PROGRESS_BYTES);
    if (!body.ok) return body.res;
    const p = parseProgressBody(body.value, now());
    if (!p.ok) return c.json({ error: p.error }, 400);
    const { player, payload, updatedAt } = p.value;
    if (!hasPlayer(player)) return c.json({ error: 'unknown player' }, 400);
    const json = JSON.stringify(payload);
    if (json.length > MAX_PROGRESS_BYTES) return c.json({ error: 'payload too large' }, 413);
    const winner = db.transaction(() => {
      const cur = selectSave.get(player, key);
      if (cur && Date.parse(cur.updated_at) >= Date.parse(updatedAt)) return cur; // ties keep the stored row
      const received = new Date(now()).toISOString();
      db.run(
        `INSERT INTO progress(player, key, payload_json, updated_at, received_at) VALUES (?,?,?,?,?)
         ON CONFLICT(player, key) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at, received_at = excluded.received_at`,
        [player, key, json, updatedAt, received],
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
