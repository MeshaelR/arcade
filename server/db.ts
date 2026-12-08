import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS players(
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS results(
  id TEXT PRIMARY KEY,
  player TEXT NOT NULL,
  game TEXT NOT NULL,
  mode TEXT NOT NULL,
  variant TEXT NOT NULL,
  seed INTEGER NOT NULL,
  gen_version INTEGER NOT NULL,
  day TEXT,
  solved INTEGER NOT NULL,
  time_ms INTEGER NOT NULL,
  moves INTEGER NOT NULL,
  hints INTEGER NOT NULL,
  completed_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  UNIQUE(player, game, mode, variant, seed, gen_version)
);
CREATE INDEX IF NOT EXISTS results_day ON results(day, player, game);
CREATE TABLE IF NOT EXISTS progress(
  player TEXT NOT NULL,
  key TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  summary TEXT,
  PRIMARY KEY(player, key)
);
CREATE TABLE IF NOT EXISTS removed_players(
  id TEXT PRIMARY KEY,
  removed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS progress_received ON progress(player, received_at);
`;

/** Older files lack progress.done/summary (the board reads them without parsing payloads) and the one-daily-per-day index. */
function migrate(db: Database): void {
  const cols = (db.query('PRAGMA table_info(progress)').all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes('done')) {
    db.run('ALTER TABLE progress ADD COLUMN done INTEGER NOT NULL DEFAULT 0');
    db.run('ALTER TABLE progress ADD COLUMN summary TEXT');
    for (const r of db.query('SELECT player, key, payload_json FROM progress').all() as { player: string; key: string; payload_json: string }[]) {
      try {
        const p = JSON.parse(r.payload_json) as { done?: unknown; summary?: unknown };
        db.run('UPDATE progress SET done = ?, summary = ? WHERE player = ? AND key = ?', [
          p.done === true ? 1 : 0,
          typeof p.summary === 'string' ? p.summary.slice(0, 40) : null,
          r.player,
          r.key,
        ]);
      } catch {
        /* corrupt row: leave the defaults */
      }
    }
  }
  // One daily result per player, game and day: the FIRST received counts, whatever variant or genVersion a later one carries.
  db.run("DELETE FROM results WHERE mode = 'daily' AND rowid NOT IN (SELECT MIN(rowid) FROM results WHERE mode = 'daily' GROUP BY player, game, day)");
  db.run("CREATE UNIQUE INDEX IF NOT EXISTS results_daily_once ON results(player, game, day) WHERE mode = 'daily'");
}

export function openDb(path: string): Database {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path, { create: true, strict: true });
  db.run('PRAGMA journal_mode = WAL');
  db.run('PRAGMA synchronous = NORMAL');
  db.run('PRAGMA busy_timeout = 5000');
  db.run('PRAGMA foreign_keys = ON');
  db.run('PRAGMA cache_size = -2000');
  db.run(SCHEMA);
  migrate(db);
  return db;
}

/** Drop dated progress rows (daily/random) not touched for `days`; sandbox saves are kept forever. */
export function pruneProgress(db: Database, days = 30, now = Date.now()): number {
  const cutoff = new Date(now - days * 86_400_000).toISOString();
  const r = db.run("DELETE FROM progress WHERE key NOT LIKE '%:sandbox' AND received_at < ?", [cutoff]);
  return r.changes;
}
