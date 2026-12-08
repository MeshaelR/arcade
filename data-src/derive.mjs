// Regenerates data-src/common-3-5.txt from enable1.txt, freq.txt and blocklist.txt.
// Usage: node data-src/derive.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const read = (f) => readFileSync(dir + f, 'utf8').split(/\r?\n/).filter(Boolean);

const TOP = 25000;
const enable = new Set(read('enable1.txt').map((w) => w.trim()));
const blocked = new Set(read('blocklist.txt').filter((l) => !l.startsWith('#')).map((w) => w.trim().toLowerCase()));

const out = [];
const seen = new Set();
read('freq.txt').slice(0, TOP).forEach((line, i) => {
  const word = line.split('\t')[0];
  if (seen.has(word)) return;
  seen.add(word);
  if (word.length < 3 || word.length > 5) return;
  if (!enable.has(word) || blocked.has(word)) return;
  out.push(`${word}\t${i + 1}`);
});

writeFileSync(dir + 'common-3-5.txt', out.join('\n') + '\n');
console.log(`common-3-5.txt: ${out.length} words`);
