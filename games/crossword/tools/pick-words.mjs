// Picks the crossword word list from data-src/common-3-5.txt.
// Usage: node games/crossword/tools/pick-words.mjs   (writes games/crossword/words.txt and clues/todo-NN.txt)
// Rules: drop names, interjections, abbreviations, crosswordese (tools/exclude.txt),
// drop inflections whose stem is a word (plural/-ed/-ing) unless kept by rule or tools/keep.txt,
// then take the most frequent survivors up to the per-length quota.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = here + '../../../';
const lines = (p) => readFileSync(p, 'utf8').split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
const words = (p) => lines(p).flatMap((l) => l.split(/\s+/));

const enable = new Set(lines(root + 'data-src/enable1.txt'));
const common = lines(root + 'data-src/common-3-5.txt').map((l) => l.split('\t')).map(([w, r]) => [w, +r]);
const exclude = new Set(words(here + 'exclude.txt'));
const keep = new Set(words(here + 'keep.txt'));
const QUOTA = { 3: +(process.env.Q3 || 600), 4: +(process.env.Q4 || 1100), 5: +(process.env.Q5 || 1454) };
const PLURAL_RANK = 2500; // plurals/3rd-person -s forms only when very common

const isStem = (s) => s.length >= 3 && enable.has(s);
function inflection(w) {
  if (keep.has(w)) return false;
  if (w.endsWith('ing') && w.length >= 5) {
    const s = w.slice(0, -3);
    if (isStem(s) || isStem(s + 'e') || (s.length > 3 && s[s.length - 1] === s[s.length - 2] && isStem(s.slice(0, -1)))) return true;
    if (w.length === 5 && enable.has(s)) return true; // being, doing, going, lying
  }
  if (w.endsWith('ed') && w.length >= 4) {
    const s = w.slice(0, -2);
    if (isStem(s) || isStem(s + 'e') || isStem(w.slice(0, -1)) || (s.length > 3 && s[s.length - 1] === s[s.length - 2] && isStem(s.slice(0, -1)))) return true;
  }
  return false;
}
function plural(w) {
  if (!w.endsWith('s') || w.endsWith('ss') || w.endsWith('us') || w.endsWith('is')) return false;
  return isStem(w.slice(0, -1)) || (w.endsWith('es') && isStem(w.slice(0, -2))) || (w.endsWith('ies') && isStem(w.slice(0, -3) + 'y'));
}

const picked = { 3: [], 4: [], 5: [] };
const droppedInfl = [];
for (const [w, rank] of common) {
  const n = w.length;
  if (exclude.has(w)) continue;
  if (inflection(w)) { droppedInfl.push(w); continue; }
  if (plural(w) && !keep.has(w) && rank > PLURAL_RANK) continue;
  if (picked[n].length < QUOTA[n]) picked[n].push(w);
}
const all = [...picked[3], ...picked[4], ...picked[5]].sort();
writeFileSync(root + 'games/crossword/words.txt', all.join('\n') + '\n');
mkdirSync(root + 'games/crossword/clues', { recursive: true });
const per = Math.ceil(all.length / 12);
// interleave so each batch has a mix of lengths and letters: batch = index mod 12 would scatter; use contiguous blocks of the sorted list instead
for (let b = 0; b < 12; b++) {
  const chunk = all.slice(b * per, (b + 1) * per);
  writeFileSync(root + `games/crossword/clues/todo-${String(b + 1).padStart(2, '0')}.txt`, chunk.join('\n') + '\n');
}
console.log(`words.txt: ${all.length} (3:${picked[3].length} 4:${picked[4].length} 5:${picked[5].length}); batch size ${per}`);
if (process.argv.includes('--dropped')) console.log(droppedInfl.join(' '));
if (process.argv.includes('--show')) for (const n of [3, 4, 5]) console.log(`\n== ${n}\n` + picked[n].join(' '));
