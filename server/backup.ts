// CLI: bun server/backup.ts <out.sqlite>
// Writes a consistent copy of the live database (ARCADE_DB, default /data/arcade.sqlite) with VACUUM INTO.
import { backupTo } from './backups';
import { openDb } from './db';

const out = process.argv[2];
if (!out) {
  console.error('usage: bun server/backup.ts <out.sqlite>');
  process.exit(2);
}
const db = openDb(process.env.ARCADE_DB ?? '/data/arcade.sqlite');
backupTo(db, out);
db.close();
console.log(`wrote ${out}`);
