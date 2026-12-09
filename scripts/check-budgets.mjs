// Fails the build when size budgets are exceeded. Run after `npm run build`.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const dist = new URL('../dist/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const INITIAL_JS_GZ_MAX = 150 * 1024;
const PRECACHE_MAX = 3 * 1024 * 1024;
const PRECACHE_TARGET = 2 * 1024 * 1024;

const fail = [];
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
if (!existsSync(join(dist, 'index.html'))) {
  console.error('dist/ is missing: run npm run build first');
  process.exit(1);
}

// --- initial route JS: what index.html loads (script + modulepreload) plus their static imports ---
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const initial = new Set();
const queue = [...html.matchAll(/<(?:script|link)[^>]*(?:src|href)="(\/[^"]+\.js)"/g)].map((m) => m[1].slice(1));
while (queue.length) {
  const f = queue.pop();
  if (initial.has(f) || !existsSync(join(dist, f))) continue;
  initial.add(f);
  const src = readFileSync(join(dist, f), 'utf8');
  // static imports only (import ... from "./x.js" / import"./x.js"); dynamic import() calls are lazy
  for (const m of src.matchAll(/(?:^|[;}\s])(?:import|export)\s*(?:[^"'`()]*?from\s*)?["'](\.\/[^"']+\.js)["']/g)) queue.push(`assets/${m[1].slice(2)}`);
}
let initialGz = 0;
for (const f of initial) initialGz += gzipSync(readFileSync(join(dist, f))).length;
console.log(`initial route JS: ${kb(initialGz)} gzipped (${initial.size} files, budget ${kb(INITIAL_JS_GZ_MAX)})`);
if (initialGz > INITIAL_JS_GZ_MAX) fail.push(`initial JS ${kb(initialGz)} > ${kb(INITIAL_JS_GZ_MAX)}`);

// --- every game is a lazy chunk (named game-<id>-<hash>.js by web/vite.config.ts), not in the initial set ---
const gamesDir = new URL('../games/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const ids = readdirSync(gamesDir, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'core').map((d) => d.name);
const assets = readdirSync(join(dist, 'assets'));
for (const id of ids) {
  const chunks = assets.filter((a) => a.startsWith(`game-${id}-`) && a.endsWith('.js'));
  if (chunks.length === 0) fail.push(`no lazy chunk for game "${id}"`);
  for (const c of chunks) if (initial.has(`assets/${c}`)) fail.push(`game chunk ${c} is in the initial route`);
  const gz = chunks.reduce((n, c) => n + gzipSync(readFileSync(join(dist, 'assets', c))).length, 0);
  console.log(`  game ${id}: ${kb(gz)} gzipped (${chunks.length} chunk${chunks.length === 1 ? '' : 's'})`);
}
console.log(`game chunks: ${ids.length} games, all lazy: ${fail.every((f) => !f.includes('game')) ? 'yes' : 'NO'}`);

// --- total precache (uncompressed bytes of everything the service worker precaches) ---
const sw = readFileSync(join(dist, 'sw.js'), 'utf8');
const urls = [...new Set([...sw.matchAll(/url:\s*"([^"]+)"/g)].map((m) => m[1]))];
if (urls.length === 0) fail.push('could not read the precache list from sw.js');
let total = 0;
for (const u of urls) {
  const p = join(dist, u.split('?')[0]);
  if (existsSync(p)) total += statSync(p).size;
  else fail.push(`precached file missing from dist: ${u}`);
}
for (const id of ids) if (!urls.some((u) => u.includes(`game-${id}-`))) fail.push(`game "${id}" is not precached (offline play would break)`);
// a Web Worker a game starts (Klondike's solver) is its own file, not a game-<id> chunk: it must be precached too, or the game falls back to the main thread offline
const workers = assets.filter((f) => /\.worker-[\w-]+\.js$/.test(f));
for (const wk of workers) if (!urls.some((u) => u.endsWith(wk))) fail.push(`worker ${wk} is not precached (offline play would lose it)`);
console.log(`workers: ${workers.length}${workers.length ? ` (${workers.join(', ')}), all precached` : ''}`);
console.log(`precache: ${urls.length} files, ${(total / 1048576).toFixed(2)} MB (budget ${PRECACHE_MAX / 1048576} MB, target ${PRECACHE_TARGET / 1048576} MB)`);
if (total > PRECACHE_MAX) fail.push(`precache ${kb(total)} > 3 MB`);
else if (total > PRECACHE_TARGET) console.warn('warning: precache is above the 2 MB target');

if (fail.length) {
  console.error('\nBUDGET FAILURES:\n- ' + fail.join('\n- '));
  process.exit(1);
}
console.log('budgets ok');
