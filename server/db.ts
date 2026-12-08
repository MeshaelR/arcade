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
  PRIMARY KEY(player, key)
);
CREATE INDEX IF NOT EXISTS progress_received ON progress(player, received_at);
`;

export function openDb(path: string): Database {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path, { create: true, strict: true });
  db.run('PRAGMA journal_mode = WAL');
  db.run('PRAGMA synchronous = NORMAL');
  db.run('PRAGMA busy_timeout = 5000');
  db.run('PRAGMA foreign_keys = ON');
  db.run('PRAGMA cache_size = -2000');
  db.run(SCHEMA);
  return db;
}

/** Drop dated progress rows (daily/random) not touched for `days`; sandbox saves are kept forever. */
export function pruneProgress(db: Database, days = 30, now = Date.now()): number {
  const cutoff = new Date(now - days * 86_400_000).toISOString();
  const r = db.run("DELETE FROM progress WHERE key NOT LIKE '%:sandbox' AND received_at < ?", [cutoff]);
  return r.changes;
}
