import { resolve } from 'node:path';
import { dirname, join } from 'node:path';
import { scheduleBackups } from './backups';
import { openDb } from './db';
import { createApp } from './app';

const port = Number(process.env.PORT ?? 8080);
const dbPath = process.env.ARCADE_DB ?? '/data/arcade.sqlite';
const distDir = resolve(process.env.ARCADE_DIST ?? 'dist');
const backupDir = process.env.ARCADE_BACKUP_DIR ?? join(dirname(dbPath), 'backup');

const db = openDb(dbPath);
const maxPlayers = process.env.ARCADE_MAX_PLAYERS ? Number(process.env.ARCADE_MAX_PLAYERS) : undefined; // e2e only
const app = createApp({ db, distDir, maxPlayers });
const server = Bun.serve({
  port,
  hostname: '0.0.0.0',
  fetch: app.fetch,
  maxRequestBodySize: 512 * 1024,
});
const stopBackups = scheduleBackups(db, backupDir);
console.log(`arcade listening on :${server.port} (db ${dbPath}, dist ${distDir})`);

let closing = false;
function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  console.log(`${signal}: shutting down`);
  stopBackups();
  void server.stop().then(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
