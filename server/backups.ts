import type { Database } from 'bun:sqlite';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pruneProgress } from './db';

/** Consistent copy of a live database: VACUUM INTO never needs the source to be quiet. */
export function backupTo(db: Database, out: string): void {
  const dir = dirname(out);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  // Write beside the target and rename over it: a failed or interrupted VACUUM never costs the previous copy,
  // and a volume-level backup never sees a truncated file under the final name.
  const tmp = `${out}.tmp`;
  rmSync(tmp, { force: true }); // VACUUM INTO refuses to overwrite
  try {
    db.run('VACUUM INTO ?', [tmp]);
    renameSync(tmp, out);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** Rolling 7 files: <dir>/arcade-<weekday 0-6>.sqlite */
export function rollingBackup(db: Database, dir: string, now = new Date()): string {
  const out = join(dir, `arcade-${now.getDay()}.sqlite`);
  backupTo(db, out);
  return out;
}

/** Backup at start-up + 1 minute, then every 24 h. Also prunes old progress rows. */
export function scheduleBackups(db: Database, dir: string, log: (m: string) => void = console.log): () => void {
  const run = () => {
    try {
      const pruned = pruneProgress(db);
      const out = rollingBackup(db, dir);
      log(`backup: wrote ${out} (pruned ${pruned} old progress rows)`);
    } catch (e) {
      log(`backup failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  let interval: ReturnType<typeof setInterval> | undefined;
  const first = setTimeout(() => {
    run();
    interval = setInterval(run, 24 * 3_600_000);
  }, 60_000);
  return () => {
    clearTimeout(first);
    if (interval) clearInterval(interval);
  };
}

