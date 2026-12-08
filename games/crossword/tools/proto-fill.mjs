// Prototype of the 5x5 fill, used to prove words.txt is big enough. Not shipped.
// Usage: node games/crossword/tools/proto-fill.mjs [words-file] [--open-only]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const file = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : here + '../words.txt';
const WORDS = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);

function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

const show = (b) => [0, 1, 2, 3, 4].map((r) => b.slice(r * 5, r * 5 + 5).map((x) => (x ? '#' : '.')).join('')).join('/');
// ---- patterns: all 180-degree-symmetric grids with 0..4 blacks that satisfy the rules
function analyse(blk) { // blk: 25 booleans; returns slots or null
  const slots = [];
  for (const dir of [0, 1]) for (let a = 0; a < 5; a++) {
    let run = [];
    for (let b = 0; b <= 5; b++) {
      const i = dir === 0 ? a * 5 + b : b * 5 + a;
      if (b < 5 && !blk[i]) run.push(i);
      else { if (run.length) { if (run.length < 3) { if (run.length >= 1) return null; } else slots.push({ dir, cells: run }); } run = []; }
    }
  }
  const white = blk.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
  const cover = new Array(25).fill(0);
  for (const s of slots) for (const c of s.cells) cover[c]++;
  if (white.some((c) => cover[c] !== 2)) return null; // every letter checked both ways
  const seen = new Set([white[0]]); const q = [white[0]];
  while (q.length) { const c = q.pop(); const r = (c / 5) | 0, k = c % 5;
    for (const [dr, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nr = r + dr, nk = k + dk; if (nr < 0 || nr > 4 || nk < 0 || nk > 4) continue; const n = nr * 5 + nk; if (!blk[n] && !seen.has(n)) { seen.add(n); q.push(n); } } }
  if (seen.size !== white.length) return null;
  return slots;
}
const pairs = []; for (let i = 0; i < 12; i++) pairs.push(i);
const patterns = [];
for (let m = 0; m < 1 << 13; m++) {
  const blk = new Array(25).fill(false);
  for (let p = 0; p < 12; p++) if (m & (1 << p)) { blk[p] = true; blk[24 - p] = true; }
  if (m & (1 << 12)) blk[12] = true;
  const n = blk.filter(Boolean).length; if (n > +(process.env.MAXB || 4)) continue;
  if (analyse(blk)) patterns.push(blk);
}
patterns.sort((a, b) => a.filter(Boolean).length - b.filter(Boolean).length);
console.log(`valid symmetric patterns (0-4 blocks): ${patterns.length}`);
if (process.argv.includes('--list')) for (const p of patterns) console.log(show(p));
// choose a fixed set: open grid + a spread

const byCount = {}; for (const p of patterns) (byCount[p.filter(Boolean).length] ??= []).push(p);
console.log(Object.entries(byCount).map(([k, v]) => `${k} blocks: ${v.length}`).join(', '));
const CHOSEN = process.argv.includes('--open-only') ? [patterns[0]] : [...patterns];

// ---- word index
const byLen = { 3: [], 4: [], 5: [] };
for (const w of WORDS) byLen[w.length].push(w);
const idx = {}; // idx[len][pos][letter] -> array of word indexes
for (const n of [3, 4, 5]) { idx[n] = Array.from({ length: n }, () => ({})); byLen[n].forEach((w, i) => { for (let p = 0; p < n; p++) (idx[n][p][w[p]] ??= []).push(i); }); }

function fill(blk, rnd, nodeLimit, memo) {
  const slots = analyse(blk).map((s) => ({ ...s, n: s.cells.length }));
  const grid = new Array(25).fill('');
  const used = new Set();
  let nodes = 0;
  // candidates for a slot given the letters already placed; memoised per pattern string ("a.e..")
  const cands = (s) => {
    let key = s.n + ':';
    for (const c of s.cells) key += grid[c] || '.';
    let r = memo.get(key);
    if (r) return r;
    let best = null; const fixed = [];
    s.cells.forEach((c, p) => { if (grid[c]) { fixed.push(p); const l2 = idx[s.n][p][grid[c]] || []; if (!best || l2.length < best.length) best = l2; } });
    if (!fixed.length) r = byLen[s.n];
    else { r = []; for (const i of best) { const w = byLen[s.n][i]; let ok = true; for (const p of fixed) if (w[p] !== grid[s.cells[p]]) { ok = false; break; } if (ok) r.push(w); } }
    memo.set(key, r); return r;
  };
  const done = new Set();
  function rec() {
    if (++nodes > nodeLimit) return false;
    let best = null, bestC = null;
    for (let i = 0; i < slots.length; i++) { if (done.has(i)) continue; const c = cands(slots[i]); if (!c.length) return false; if (!bestC || c.length < bestC.length) { best = i; bestC = c; } }
    if (best === null) return true;
    const arr = bestC.filter((w) => !used.has(w));
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    const s = slots[best]; done.add(best);
    for (const w of arr.slice(0, +(process.env.CAP || 40))) {
      const prev = s.cells.map((c) => grid[c]); s.cells.forEach((c, p) => (grid[c] = w[p])); used.add(w);
      if (rec()) return true;
      used.delete(w); s.cells.forEach((c, p) => (grid[c] = prev[p]));
    }
    done.delete(best); return false;
  }
  const ok = rec();
  return ok ? { grid: grid.slice(), slots, nodes } : null;
}

const NODE_LIMIT = +(process.env.NL || 150);
function generate(seed) {
  const memo = new Map();
  const rnd0 = mulberry32(hash(seed));
  const start = Math.floor(rnd0() * CHOSEN.length);
  for (let attempt = 0; attempt < +(process.env.ATT || 60); attempt++) {
    const rnd = mulberry32(hash(seed + '#' + attempt));
    for (let k = 0; k < CHOSEN.length; k++) {
      const pi = (start + k) % CHOSEN.length;
      const r = fill(CHOSEN[pi], rnd, NODE_LIMIT, memo);
      if (r) return { ...r, pi, attempt, fell: k };
    }
  }
  return null;
}

// ---- 365 consecutive daily seeds
const times = []; let fails = 0, fallbacks = 0, derived = 0; const pc = {};
const base = Date.UTC(2026, 0, 1);
for (let d = 0; d < 365; d++) {
  const seed = 'mini:' + new Date(base + d * 864e5).toISOString().slice(0, 10);
  const t = performance.now(); const r = generate(seed); const dt = performance.now() - t;
  times.push(dt);
  if (!r) { fails++; continue; }
  if (r.fell) fallbacks++; if (r.attempt) derived++;
  const nb = CHOSEN[r.pi].filter(Boolean).length; pc[nb] = (pc[nb] || 0) + 1;
  const words = r.slots.map((s) => s.cells.map((c) => r.grid[c]).join(''));
  if (new Set(words).size !== words.length) throw new Error('duplicate');
  for (const w of words) if (!WORDS.includes(w)) throw new Error('not in list ' + w);
}
times.sort((a, b) => a - b);
console.log(`365 seeds: fails=${fails} patternFallbacks=${fallbacks} derivedSeeds=${derived} blocks-histogram=${JSON.stringify(pc)}`);
console.log(`ms: median=${times[182].toFixed(1)} p95=${times[346].toFixed(1)} max=${times[364].toFixed(1)}`);

if (process.argv.includes('--per-pattern')) {
  const lim = +(process.env.LIMIT || 2000);
  patterns.forEach((p, pi) => {
    let ok = 0, tms = 0; const N = 40;
    for (let s = 0; s < N; s++) { const t = performance.now(); const r = fill(p, mulberry32(hash('pp' + s)), lim, new Map()); tms += performance.now() - t; if (r) ok++; }
    console.log(show(p), `ok ${ok}/${N} avg ${(tms / N).toFixed(1)}ms`);
  });
}
