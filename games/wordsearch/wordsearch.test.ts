import { describe, expect, it } from 'vitest';
import logic, { SPECS, cellsOf, wordAt } from './index';
import type { WsPuzzle } from './index';
import { BLOCKED } from './blocklist';
import { DIRS, lineBetween, snapPath } from './geometry';
import { THEMES } from './themes';

const VARIANTS = ['easy', 'normal', 'hard', 'big', 'huge', 'giant'] as const;
const seeds = (n: number) => Array.from({ length: n }, (_, i) => 10000 + ((i * 7919 + 13) % 90000));
const rev = (s: string) => [...s].reverse().join('');

/** Independent of the generator: every row, column and diagonal as a string, read both ways. */
function lines(grid: string, size: number): string[] {
  const at = (r: number, c: number) => grid[r * size + c]!;
  const out: string[] = [];
  for (let r = 0; r < size; r++) out.push(Array.from({ length: size }, (_, c) => at(r, c)).join(''));
  for (let c = 0; c < size; c++) out.push(Array.from({ length: size }, (_, r) => at(r, c)).join(''));
  for (let k = -(size - 1); k < size; k++) {
    const d1: string[] = [];
    const d2: string[] = [];
    for (let r = 0; r < size; r++) {
      if (r + k >= 0 && r + k < size) d1.push(at(r, r + k));
      if (size - 1 - r - k >= 0 && size - 1 - r - k < size) d2.push(at(r, size - 1 - r - k));
    }
    out.push(d1.join(''), d2.join(''));
  }
  return out.flatMap((l) => [l, rev(l)]);
}

function occurrences(all: readonly string[], word: string): number {
  let n = 0;
  for (const l of all) for (let i = l.indexOf(word); i >= 0; i = l.indexOf(word, i + 1)) n++;
  // every line is read both ways, so a palindrome is seen twice
  return n / (word === rev(word) ? 2 : 1);
}

describe('themes', () => {
  it('has 30 themes of at least 25 clean words', () => {
    expect(THEMES).toHaveLength(30);
    expect(new Set(THEMES.map((t) => t.name)).size).toBe(30);
    for (const t of THEMES) {
      expect(t.words.length, t.name).toBeGreaterThanOrEqual(25);
      expect(new Set(t.words).size, t.name).toBe(t.words.length);
      for (const w of t.words) {
        expect(w, t.name).toMatch(/^[a-z]{3,10}$/);
        for (const b of BLOCKED) expect(w.includes(b) || rev(w).includes(b), `${w} hides ${b}`).toBe(false);
        for (const o of t.words) if (o !== w) expect(o.includes(w) || rev(o).includes(w), `${w} inside ${o}`).toBe(false);
      }
    }
  });
});

describe('blocklist', () => {
  it('also holds the crude near-spellings a reader takes for the real word', () => {
    for (const w of ['fuk', 'fuc', 'fck', 'fux', 'kkk', 'nigg', 'kunt', 'stfu', 'wtf']) expect(BLOCKED.has(w), w).toBe(true);
  });
});

describe('generate', () => {
  it('is deterministic: same seed, deep-equal and byte-identical', () => {
    for (const v of VARIANTS) {
      for (const s of seeds(40)) {
        const a = logic.generate(s, v);
        expect(a).toEqual(logic.generate(s, v));
        expect(JSON.stringify(a)).toBe(JSON.stringify(logic.generate(s, v)));
      }
    }
  });

  it('differs between seeds and variants', () => {
    expect(logic.generate(10001, 'normal').grid).not.toBe(logic.generate(10002, 'normal').grid);
    expect(logic.generate(10001, 'easy').size).toBe(10);
  });

  it.each(VARIANTS)('%s: 1,000 seeds, every list word exactly once, nothing blocked, directions respected', (v) => {
    const spec = SPECS[v]!;
    const allowed = new Set(spec.dirs.map((d) => DIRS[d]!.join(',')));
    for (const seed of seeds(1000)) {
      const p = logic.generate(seed, v);
      expect(p.size).toBe(spec.size);
      expect(p.grid).toMatch(new RegExp(`^[A-Z]{${spec.size * spec.size}}$`));
      expect(p.words).toHaveLength(spec.count);
      expect(new Set(p.words.map((w) => w.word)).size).toBe(spec.count);
      expect(THEMES.some((t) => t.name === p.theme && p.words.every((w) => t.words.includes(w.word.toLowerCase())))).toBe(true);
      const all = lines(p.grid, p.size);
      for (const w of p.words) {
        const cells = cellsOf(p, p.words.indexOf(w));
        expect(cells.map((i) => p.grid[i]).join('')).toBe(w.word);
        const [r0, c0] = [Math.floor(w.start / p.size), w.start % p.size];
        const [r1, c1] = [Math.floor(w.end / p.size), w.end % p.size];
        const dir = [Math.sign(r1 - r0), Math.sign(c1 - c0)].join(',');
        expect(allowed.has(dir), `${v} ${seed} ${w.word} ${dir}`).toBe(true);
        expect(occurrences(all, w.word), `${v} ${seed} ${w.word}`).toBe(1);
      }
      expect(p.words.map((w) => w.word)).toEqual(p.words.map((w) => w.word).sort());
      for (const b of BLOCKED) {
        const up = b.toUpperCase();
        for (const l of all) if (l.includes(up)) throw new Error(`${v} ${seed}: blocked "${b}" in grid`);
      }
    }
  }, 120_000);

  it('hard puzzles really use reversed words and diagonals; easy never does', () => {
    let reversed = 0;
    let diagonal = 0;
    for (const seed of seeds(60)) {
      for (const w of logic.generate(seed, 'hard').words) {
        const dr = Math.sign(Math.floor(w.end / 12) - Math.floor(w.start / 12));
        const dc = Math.sign((w.end % 12) - (w.start % 12));
        if (dc < 0 || dr < 0 && dc === 0) reversed++;
        if (dr !== 0 && dc !== 0) diagonal++;
      }
      for (const w of logic.generate(seed, 'easy').words) {
        expect(w.end % 10).toBeGreaterThanOrEqual(w.start % 10);
        expect(Math.floor(w.end / 10)).toBeGreaterThanOrEqual(Math.floor(w.start / 10));
      }
    }
    expect(reversed).toBeGreaterThan(100);
    expect(diagonal).toBeGreaterThan(100);
  });

  it('the big grids use all eight directions every time, and the top two mostly go backwards or slanting', () => {
    for (const v of ['big', 'huge', 'giant'] as const) {
      let mean = 0;
      let all = 0;
      for (const seed of seeds(80)) {
        const p = logic.generate(seed, v);
        const used = new Set<string>();
        for (const w of p.words) {
          const dr = Math.sign(Math.floor(w.end / p.size) - Math.floor(w.start / p.size));
          const dc = Math.sign((w.end % p.size) - (w.start % p.size));
          used.add(`${dr},${dc}`);
          all++;
          if (!(dr === 0 && dc === 1) && !(dr === 1 && dc === 0)) mean++;
        }
        expect(used.size, `${v} ${seed}`).toBeGreaterThanOrEqual(7);
      }
      expect(mean / all, v).toBeGreaterThan(v === 'big' ? 0.7 : 0.82);
    }
  });

  it('the big grids hide false starts: words that begin right and break off', () => {
    let starts = 0;
    for (const seed of seeds(20)) {
      const p = logic.generate(seed, 'giant');
      const all = lines(p.grid, p.size);
      for (const w of p.words) if (w.word.length >= 6) starts += occurrences(all, w.word.slice(0, -2)) - 1;
    }
    expect(starts).toBeGreaterThan(20 * 5);
  });

  it('genVersion 2 snapshots for 3 seeds', () => {
    expect(logic.genVersion).toBe(2); // bump this AND re-record the snapshots when generate() output changes
    const shot = (seed: number, v: string) => {
      const p = logic.generate(seed, v);
      return { theme: p.theme, size: p.size, rows: Array.from({ length: p.size }, (_, r) => p.grid.slice(r * p.size, (r + 1) * p.size)), words: p.words.map((w) => `${w.word}:${w.start}-${w.end}`) };
    };
    expect({ easy: shot(12345, 'easy'), normal: shot(48213, 'normal'), hard: shot(99999, 'hard') }).toMatchSnapshot();
    expect({ big: shot(12345, 'big'), giant: shot(48213, 'giant') }).toMatchSnapshot();
  });
});

describe('geometry', () => {
  it('lineBetween follows the 8 directions and refuses the rest', () => {
    expect(lineBetween(10, 0, 3)).toEqual([0, 1, 2, 3]);
    expect(lineBetween(10, 33, 3)).toEqual([33, 23, 13, 3]);
    expect(lineBetween(10, 0, 22)).toEqual([0, 11, 22]);
    expect(lineBetween(10, 22, 0)).toEqual([22, 11, 0]);
    expect(lineBetween(10, 4, 4)).toEqual([4]);
    expect(lineBetween(10, 0, 21)).toBeNull();
  });
  it('snapPath snaps to the nearest of 8 directions and stays on the grid', () => {
    const c = (r: number, col: number) => r * 10 + col;
    expect(snapPath(10, c(5, 5), 0.2, 0.2)).toEqual([c(5, 5)]);
    expect(snapPath(10, c(5, 5), 2.9, 0.4)).toEqual([c(5, 5), c(5, 6), c(5, 7), c(5, 8)]);
    expect(snapPath(10, c(5, 5), 0.3, -2.2)).toEqual([c(5, 5), c(4, 5), c(3, 5)]);
    expect(snapPath(10, c(5, 5), 2.1, 2.3)).toEqual([c(5, 5), c(6, 6), c(7, 7)]);
    expect(snapPath(10, c(5, 5), -1.9, 2.2)).toEqual([c(5, 5), c(6, 4), c(7, 3)]);
    expect(snapPath(10, c(0, 0), -3, 0)).toEqual([c(0, 0)]);
    expect(snapPath(10, c(0, 8), 5, 0)).toEqual([c(0, 8), c(0, 9)]);
    expect(snapPath(10, c(9, 9), 4, 4)).toEqual([c(9, 9)]);
  });
});

describe('rules', () => {
  const p: WsPuzzle = logic.generate(48213, 'normal');
  const s0 = logic.initialState(p);

  it('wordAt matches either drag direction and rejects anything else', () => {
    const w = p.words[3]!;
    const cells = cellsOf(p, 3);
    expect(wordAt(p, cells)).toBe(3);
    expect(wordAt(p, [...cells].reverse())).toBe(3);
    expect(wordAt(p, cells.slice(0, -1))).toBe(-1);
    expect(wordAt(p, [w.start])).toBe(-1);
  });
  it('completes when every word is found', () => {
    expect(logic.isComplete(p, s0)).toBe(false);
    let s = s0;
    p.words.forEach((_, i) => (s = { ...s, found: [...s.found, i], tries: s.tries + 1 }));
    expect(logic.isComplete(p, s)).toBe(true);
    expect(logic.score(p, { ...s, hints: 2 })).toEqual({ solved: true, moves: p.words.length, hints: 2 });
    expect(logic.summary!(p, s)).toBe('10/10');
  });
  it('validate accepts good states and rejects damaged ones', () => {
    expect(logic.validate!(p, s0)).toBe(true);
    expect(logic.validate!(p, { found: [0, 4], tries: 3, hints: 1 })).toBe(true);
    for (const bad of [null, 5, {}, { found: [0, 0], tries: 0, hints: 0 }, { found: [99], tries: 0, hints: 0 }, { found: [-1], tries: 0, hints: 0 }, { found: [0], tries: -1, hints: 0 }, { found: [0], tries: 0 }, { found: 'x', tries: 0, hints: 0 }]) {
      expect(logic.validate!(p, bad), JSON.stringify(bad)).toBe(false);
    }
  });
  it('state stays tiny', () => {
    const full = { found: p.words.map((_, i) => i), tries: 999, hints: 99 };
    expect(JSON.stringify(full).length).toBeLessThan(200);
  });
  it('share names the theme, the day or seed, and the result', () => {
    const s = { found: [0, 1, 2], tries: 5, hints: 1 };
    const text = logic.share(p, s, { mode: 'daily', day: '2026-12-08', seed: 1, variant: 'normal', timeMs: 133_000 });
    expect(text).toContain(p.theme);
    expect(text).toContain('3/10 in 2:13 · 1 hint');
    expect(text.match(/🟩/g)).toHaveLength(3);
    expect(text.split('\n')[0]).toBe(p.theme); // the shell adds the icon, name, variant, day or seed and the link
  });
});
