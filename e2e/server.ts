// Starts the real server against a fresh temporary database. Used by playwright.config.ts.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.ARCADE_DB = join(mkdtempSync(join(tmpdir(), 'arcade-e2e-')), 'arcade.sqlite');
process.env.ARCADE_MAX_PLAYERS = '500'; // the suite creates many throw-away players
await import('../server/index.ts');
