// Audits games/wordsearch/themes.ts: prints every rule violation, plus words ENABLE does not know.
// Usage: node games/wordsearch/tools/check-themes.mjs   (Node 24 strips the TypeScript types itself)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BLOCKED } from '../blocklist.ts';
import { THEMES } from '../themes.ts';

const enable = new Set(
  readFileSync(fileURLToPath(new URL('../../../data-src/enable1.txt', import.meta.url)), 'utf8').split(/\r?\n/).map((w) => w.trim()),
);
const rev = (s) => [...s].reverse().join('');
let problems = 0;
const say = (m) => {
  problems++;
  console.log(m);
};

console.log(`${THEMES.length} themes`);
for (const th of THEMES) {
  const ws = th.words;
  if (ws.length < 25) say(`${th.name}: only ${ws.length} words`);
  if (new Set(ws).size !== ws.length) say(`${th.name}: duplicate word`);
  for (const w of ws) {
    if (!/^[a-z]{3,10}$/.test(w)) say(`${th.name}: bad shape "${w}"`);
    if (!enable.has(w)) console.log(`  note: ${th.name}: "${w}" is not in ENABLE`);
    for (const b of BLOCKED) {
      if (w.includes(b) || rev(w).includes(b)) say(`${th.name}: "${w}" hides blocked "${b}"`);
    }
    for (const o of ws) {
      if (o !== w && (o.includes(w) || rev(o).includes(w))) say(`${th.name}: "${w}" is inside "${o}"`);
    }
  }
}
console.log(problems ? `${problems} problems` : 'themes ok');
process.exit(problems ? 1 : 0);
