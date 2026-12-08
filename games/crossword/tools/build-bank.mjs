// Merges clues/part-*.json into the shipped clue bank games/crossword/clues.json and prints a report.
// Usage:
//   node games/crossword/tools/build-bank.mjs                 merge the writers' parts (the real bank)
//   node games/crossword/tools/build-bank.mjs --placeholder   dummy clues for every word in words.txt (development only)
//   add --verbose to list every dropped word with its reason
//
// A part file maps word -> ["plain clue", "trickier clue"], or null (the writer dropped the word).
// An entry is DROPPED (the word then leaves the fill list, because the list is exactly the keys of clues.json) when
// it is null, not in words.txt, not exactly two strings, either clue is empty or longer than 45 characters,
// either clue contains its answer or a same-root form, or the two clues are identical.
// After a real build, run `npx vitest run games/crossword -u` once: the pinned snapshot depends on the word list.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = here + '../';
const MAX = 45;
const verbose = process.argv.includes('--verbose');
const placeholder = process.argv.includes('--placeholder');

const words = readFileSync(root + 'words.txt', 'utf8').split(/\r?\n/).filter(Boolean);
const inList = new Set(words);

const letters = (s) => s.toLowerCase().match(/[a-z]+/g) ?? [];

/** Does the clue use the answer or a word built on the same root? */
function leaks(answer, clue) {
  const toks = letters(clue);
  if (answer.length <= 3) {
    // short words are also the start of unrelated words (ant/antique), so only exact forms and plain inflections count
    const re = new RegExp(`^${answer}(s|es|d|ed|ing|ly)?$`);
    return toks.some((t) => re.test(t));
  }
  // drop a final e/s/y/ed/ing so abide also catches abiding, party also parties
  let stem = answer.replace(/(ies|ing|ed|es|s|e|y)$/, '');
  if (stem.length < 4) stem = answer.slice(0, 4);
  return toks.some((t) => t.startsWith(stem) || (t.length >= 4 && stem.startsWith(t) && t.length >= stem.length - 1));
}

const bank = {};
const report = { parts: 0, entries: 0, kept: 0, drops: {}, lists: {} };
const drop = (word, why) => {
  report.drops[why] = (report.drops[why] ?? 0) + 1;
  (report.lists[why] ??= []).push(word);
};

if (placeholder) {
  words.forEach((w, n) => (bank[w] = [`Dummy A #${n}`, `Dummy B #${n}`]));
  report.kept = words.length;
} else {
  const dir = root + 'clues/';
  const parts = existsSync(dir) ? readdirSync(dir).filter((f) => /^part-\d+\.json$/.test(f)).sort() : [];
  const origin = {};
  for (const f of parts) {
    report.parts++;
    let data;
    try {
      data = JSON.parse(readFileSync(dir + f, 'utf8'));
    } catch (e) {
      console.error(`${f}: not valid JSON (${e.message}); skipped`);
      continue;
    }
    for (const [word, val] of Object.entries(data)) {
      report.entries++;
      if (!inList.has(word)) { drop(word, 'not in words.txt'); continue; }
      if (word in origin) { drop(word, `duplicate (also in ${origin[word]})`); continue; }
      origin[word] = f;
      if (val === null) { drop(word, 'null (writer dropped the word)'); continue; }
      if (!Array.isArray(val) || val.length !== 2 || val.some((c) => typeof c !== 'string')) { drop(word, 'not exactly two clues'); continue; }
      const [a, b] = val.map((c) => c.trim());
      if (!a || !b) { drop(word, 'empty clue'); continue; }
      if (a.length > MAX || b.length > MAX) { drop(word, `clue over ${MAX} chars`); continue; }
      if (leaks(word, a) || leaks(word, b)) { drop(word, 'clue contains its answer or a same-root form'); continue; }
      if (a.toLowerCase() === b.toLowerCase()) { drop(word, 'both clues identical'); continue; }
      bank[word] = [a, b];
      report.kept++;
    }
  }
  for (const w of words) if (!(w in origin)) (report.lists['in words.txt but no clue written'] ??= []).push(w);
}

const keys = Object.keys(bank).sort();
const body = '{\n' + keys.map((k) => `${JSON.stringify(k)}:${JSON.stringify(bank[k])}`).join(',\n') + '\n}\n';
writeFileSync(root + 'clues.json', body);

const byLen = { 3: 0, 4: 0, 5: 0 };
for (const k of keys) byLen[k.length]++;
console.log(placeholder ? 'PLACEHOLDER bank (dummy clues, development only)' : `merged ${report.parts} part files, ${report.entries} entries`);
console.log(`kept ${keys.length} words (3 letters: ${byLen[3]}, 4: ${byLen[4]}, 5: ${byLen[5]}) of ${words.length} in words.txt`);
for (const [why, n] of Object.entries(report.drops)) console.log(`  dropped ${n}: ${why}`);
const missing = report.lists['in words.txt but no clue written'];
if (missing) console.log(`  ${missing.length} words in words.txt have no clue and are out of the fill list`);
if (verbose) for (const [why, list] of Object.entries(report.lists)) console.log(`${why}: ${list.join(' ')}`);
console.log(`wrote games/crossword/clues.json (${(body.length / 1024).toFixed(0)} KB)`);
if (!placeholder && keys.length < 2500) console.log(`WARNING: fewer than 2,500 words; the brief wants 2,500 to 4,000. Check the fill still succeeds (npx vitest run games/crossword).`);
