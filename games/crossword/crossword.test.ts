import { describe, expect, it } from 'vitest';
import bank from './clues.json' with { type: 'json' };
import longBank from './clues-long.json' with { type: 'json' };
import { dailySeed } from '../core/daily';
import game from './index';
import { bankSize, clueOf, sameRoot } from './generate';
import { EXTENDED, MAXI, MIDI, OPEN_GRID, PATTERNS, PRIMARY, SIZE, patternProblem, slotsOf } from './grid';
import * as play from './play';
import type { CwPuzzle, CwState } from './types';

// games/ is compiled without DOM or node types
declare const performance: { now(): number };
declare const console: { log(...args: unknown[]): void };

const gen = (seed: number) => game.generate(seed, 'mini');
const SEEDS_1000 = Array.from({ length: 1000 }, (_, i) => 100_000 + i * 7);

/** Everything a grid must satisfy, checked from the finished puzzle alone. */
function problems(p: CwPuzzle, set: readonly string[] = PATTERNS, size = 5, maxBlocks = 8): string[] {
  const out: string[] = [];
  const n = size * size;
  if (p.size !== size || p.solution.length !== n || p.nums.length !== n) out.push('size');
  const pat = [...p.solution].map((c) => (c === '#' ? '#' : '.')).join('');
  if (patternProblem(pat, size)) out.push(`pattern: ${patternProblem(pat, size)}`);
  if (!set.includes(pat) || set[p.pattern] !== pat) out.push('pattern not from the fixed set');
  const blocks = [...pat].filter((c) => c === '#').length;
  if (blocks > maxBlocks || (size === 5 && blocks % 2)) out.push(`odd block count ${blocks}`);
  if (/[^a-z#]/.test(p.solution)) out.push('bad solution chars');
  const slots = slotsOf(pat);
  if (p.entries.length !== slots.length) out.push('entry count');
  const seen = new Set<string>();
  const cover = new Array<number>(n).fill(0);
  for (const e of p.entries) {
    const step = e.dir === 0 ? 1 : size;
    let word = '';
    for (let k = 0; k < e.len; k++) {
      word += p.solution[e.start + k * step];
      cover[e.start + k * step]!++;
    }
    if (word !== e.answer) out.push(`answer mismatch ${e.answer}`);
    if (e.len < 3) out.push('short entry');
    if (seen.has(e.answer)) out.push(`duplicate ${e.answer}`);
    seen.add(e.answer);
    const pair = clueOf(e.answer);
    if (!pair) out.push(`word not in clue bank: ${e.answer}`);
    else if (!pair.includes(e.clue)) out.push(`clue is not one of the bank's: ${e.answer}`);
    if (e.clue.length === 0 || e.clue.length > (size === 5 ? 45 : 52)) out.push(`clue length ${e.clue.length}`);
    if (new RegExp(String.raw`\b${e.answer}`, 'i').test(e.clue)) out.push(`clue contains answer ${e.answer}`);
    if (p.nums[e.start] !== e.num || e.num < 1) out.push('numbering');
  }
  const answers = [...seen];
  for (const [i, a] of answers.entries()) for (const b of answers.slice(i + 1)) if (sameRoot(a, b)) out.push(`same root ${a}/${b}`);
  for (let i = 0; i < n; i++) if (p.solution[i] !== '#' && cover[i] !== 2) out.push(`cell ${i} not checked both ways`);
  const nums = p.entries.filter((e) => e.dir === 0).map((e) => e.num);
  if (nums.some((n, i) => i > 0 && n <= (nums[i - 1] as number))) out.push('across order');
  return out;
}

describe('patterns', () => {
  it('are exactly the valid symmetric grids with at most 8 blocks (open grid unused), and each is valid', () => {
    const found: string[] = [];
    for (let m = 0; m < 1 << 13; m++) {
      const blk = new Array<boolean>(25).fill(false);
      for (let p = 0; p < 12; p++) if (m & (1 << p)) blk[p] = blk[24 - p] = true;
      if (m & (1 << 12)) blk[12] = true;
      if (blk.filter(Boolean).length > 8) continue;
      const pat = blk.map((b) => (b ? '#' : '.')).join('');
      if (patternProblem(pat) === null) found.push(pat);
    }
    expect(found.sort()).toEqual([OPEN_GRID, ...PATTERNS].sort());
    for (const pat of PATTERNS) expect(patternProblem(pat)).toBeNull();
    expect(PRIMARY.length + EXTENDED.length).toBe(11);
    for (const pat of PRIMARY) expect([...pat].filter((c) => c === '#').length).toBeLessThanOrEqual(4);
  });
  it('the validator rejects what it should', () => {
    expect(patternProblem('#'.repeat(25))).not.toBeNull();
    expect(patternProblem('#...' + '.'.repeat(21))).not.toBeNull(); // not symmetric
    expect(patternProblem('..#..' + '.'.repeat(15) + '..#..')).not.toBeNull(); // 2-letter runs
    expect(patternProblem('.'.repeat(12) + '#' + '.'.repeat(12))).not.toBeNull(); // centre block: 2-letter runs
  });
});

describe('generation', () => {
  it('the bank is big enough to mean something', () => {
    expect(bankSize()).toBeGreaterThan(1000);
  });
  it('is deterministic: same seed, deep-equal output (and clue text)', () => {
    for (const seed of [1, 48213, 4294967295, 12345678]) expect(gen(seed)).toEqual(gen(seed));
    expect(JSON.stringify(gen(777))).toBe(JSON.stringify(gen(777)));
  });
  it('differs between seeds', () => {
    expect(new Set([1, 2, 3, 4, 5, 6].map((s) => gen(s).solution)).size).toBeGreaterThan(4);
  });
  it('1,000 seeds all yield valid, fully clued grids', { timeout: 180_000 }, () => {
    gen(1);
    const bad: string[] = [];
    const patterns = new Set<number>();
    let worst = 0;
    for (const seed of SEEDS_1000) {
      const t = performance.now();
      const p = gen(seed);
      worst = Math.max(worst, performance.now() - t);
      patterns.add(p.pattern);
      if (p.pattern >= PRIMARY.length) bad.push(`${seed}: used an extended pattern`);
      const pr = problems(p);
      if (pr.length) bad.push(`${seed}: ${pr.join('; ')}`);
    }
    expect(bad).toEqual([]);
    expect(patterns.size).toBeGreaterThanOrEqual(5);
    console.log(`crossword 1,000 random seeds: slowest fill ${worst.toFixed(1)} ms`);
    expect(worst).toBeLessThan(200);
  });
  it('365 consecutive daily seeds each fill in under 200 ms', { timeout: 120_000 }, () => {
    gen(1); // builds the word index once; that is start-up, not a puzzle
    const times: number[] = [];
    const d0 = Date.UTC(2026, 0, 1);
    for (let d = 0; d < 365; d++) {
      const day = new Date(d0 + d * 864e5).toISOString().slice(0, 10);
      const t = performance.now();
      const p = gen(dailySeed('crossword', day));
      times.push(performance.now() - t);
      expect(problems(p), day).toEqual([]);
      expect(p.pattern, `${day} uses an extended pattern`).toBeLessThan(PRIMARY.length); // 0 to 4 blocks, as specified
    }
    const s = [...times].sort((a, b) => a - b);
    console.log(`crossword daily fill, 365 days: median ${s[182]!.toFixed(1)} ms, p95 ${s[346]!.toFixed(1)} ms, max ${s[364]!.toFixed(1)} ms`);
    expect(s[364]!).toBeLessThan(200);
  });
  it('a year of dailies rarely repeats a grid, and no answer dominates', { timeout: 120_000 }, () => {
    // About 40,000 grids exist at 0-4 blocks with this bank, and a few short words sit in a big share of them, so some
    // repeats are certain (tools/extra.txt says why); this guards against the search narrowing further.
    const d0 = Date.UTC(2026, 11, 8);
    const grids = new Set<string>();
    const count = new Map<string, number>();
    for (let d = 0; d < 365; d++) {
      const day = new Date(d0 + d * 864e5).toISOString().slice(0, 10);
      const p = gen(dailySeed('crossword', day));
      grids.add(p.solution);
      for (const e of p.entries) count.set(e.answer, (count.get(e.answer) ?? 0) + 1);
    }
    const top = [...count].sort((a, b) => b[1] - a[1])[0] as [string, number];
    console.log(`crossword 365 dailies from 2026-12-08: ${grids.size} distinct grids, commonest answer ${top[0]} on ${top[1]} days`);
    expect(grids.size).toBeGreaterThanOrEqual(335);
    expect(top[1]).toBeLessThanOrEqual(55);
  });
  it('pins three seeds to genVersion 3', () => {
    expect(game.genVersion).toBe(3);
    // The grid depends on the word list (the clue bank's keys): after rebuilding the bank run `vitest -u` and bump genVersion if players had saves.
    const view = (seed: number) => {
      const p = gen(seed);
      return { seed, pattern: p.pattern, rows: p.solution.match(/.{5}/g), entries: p.entries.map((e) => `${e.num}${e.dir ? 'D' : 'A'} ${e.answer}: ${e.clue}`) };
    };
    expect([view(1), view(48213), view(dailySeed('crossword', '2026-12-08'))]).toMatchSnapshot();
  });
});

describe('play rules', () => {
  const p = gen(48213);
  const fresh = () => play.initialState(p);
  /** Type a whole string through the rules, as the keyboard would. */
  const typeAll = (s: CwState, letters: string) => [...letters].reduce((a, ch) => play.typeLetter(p, a, ch), s);
  const solve = (s: CwState): CwState => ({ ...s, g: p.solution });
  const first = p.entries[0]!;

  it('starts empty on the first letter cell, across, JSON-safe, and valid', () => {
    const s = fresh();
    expect(s.g.replaceAll('#', '').replaceAll('.', '')).toBe('');
    expect(p.solution[s.sel]).not.toBe('#');
    expect(s.dir).toBe(0);
    expect(play.validState(p, JSON.parse(JSON.stringify(s)))).toBe(true);
    expect(game.isComplete(p, s)).toBe(false);
  });
  it('typing fills the cell, advances along the entry, and counts a move per letter', () => {
    let s = fresh();
    s = play.selectEntry(p, s, 0);
    const cells = play.entryCells(p, 0);
    s = play.typeLetter(p, s, first.answer[0]!);
    expect(s.g[cells[0]!]).toBe(first.answer[0]);
    expect(s.sel).toBe(cells[1]);
    expect(s.moves).toBe(1);
  });
  it('skips filled cells and jumps to the next clue when an entry is complete', () => {
    let s = play.selectEntry(p, fresh(), 0);
    s = typeAll(s, first.answer);
    // across entry 0 is full: the cursor moved to the first empty cell of another entry
    expect(play.entryRight(p, s, 0)).toBe(true);
    expect(play.currentEntry(p, s)).not.toBe(0);
    expect(s.g[s.sel]).toBe('.');
    expect(s.moves).toBe(first.len);
  });
  it('typing on a full grid stays inside the entry and a revealed cell is locked', () => {
    let s = solve(fresh());
    expect(play.currentEntry(p, play.typeLetter(p, s, 'z'))).toBe(play.currentEntry(p, s));
    s = play.reveal(p, fresh(), 'letter').state;
    const locked = play.typeLetter(p, s, s.g[s.sel] === 'a' ? 'b' : 'a');
    expect(locked.g[s.sel]).toBe(p.solution[s.sel]);
    expect(locked.moves).toBe(0);
  });
  it('ignores anything that is not a lower-case letter', () => {
    const s = fresh();
    for (const ch of ['A', '1', ' ', 'ab', '']) expect(play.typeLetter(p, s, ch)).toBe(s);
  });
  it('backspace clears the letter, then steps back and clears the one before', () => {
    let s = typeAll(play.selectEntry(p, fresh(), 0), first.answer.slice(0, 2));
    const cells = play.entryCells(p, 0);
    expect(s.sel).toBe(cells[2]);
    s = play.backspace(p, s); // empty cell: step back and clear
    expect(s.sel).toBe(cells[1]);
    expect(s.g[cells[1]!]).toBe('.');
    s = typeAll(s, first.answer[1]!);
    s = play.backspace(p, { ...s, sel: cells[0]! }); // filled cell: clear in place
    expect(s.sel).toBe(cells[0]);
    expect(s.g[cells[0]!]).toBe('.');
    expect(play.backspace(p, s)).toBe(s); // at the start of an entry with nothing to clear
  });
  it('correcting a letter in a finished word stays in that word', () => {
    const cells = play.entryCells(p, 0);
    let s = typeAll(play.selectEntry(p, fresh(), 0), first.answer);
    expect(play.currentEntry(p, s)).not.toBe(0); // the entry was finished, so the cursor moved on
    s = { ...s, sel: cells[1]!, dir: first.dir };
    s = play.typeLetter(p, s, first.answer[1] === 'q' ? 'z' : 'q'); // a correction
    expect(play.currentEntry(p, s)).toBe(0);
    expect(s.sel).toBe(cells[2]); // next cell of the same entry
    s = play.typeLetter(p, { ...s, sel: cells[first.len - 1]! }, 'q'); // last cell: stays put
    expect(s.sel).toBe(cells[first.len - 1]);
    expect(play.currentEntry(p, s)).toBe(0);
  });
  it('typing the last empty cell of an entry still jumps to the next clue', () => {
    const cells = play.entryCells(p, 0);
    let s = typeAll(play.selectEntry(p, fresh(), 0), first.answer.slice(0, -1));
    expect(s.sel).toBe(cells[first.len - 1]);
    s = play.typeLetter(p, s, first.answer.at(-1)!);
    expect(play.currentEntry(p, s)).not.toBe(0);
  });
  it('backspace right after a jump returns to the letter just typed', () => {
    const cells = play.entryCells(p, 0);
    const before = typeAll(play.selectEntry(p, fresh(), 0), first.answer.slice(0, -1));
    const after = play.typeLetter(p, before, 'q');
    const j = play.jumpOf(p, before, after);
    expect(j).toEqual({ cell: cells[first.len - 1], dir: first.dir, at: after.sel });
    const undone = play.undoJump(p, after, j)!;
    expect(undone.sel).toBe(cells[first.len - 1]);
    expect(undone.dir).toBe(first.dir);
    expect(undone.g[cells[first.len - 1]!]).toBe('.');
    for (const c of cells.slice(0, -1)) expect(undone.g[c]).toBe(after.g[c]); // the rest of the word is untouched
    expect(play.undoJump(p, { ...after, sel: cells[0]! }, j)).toBeNull(); // the cursor moved on: ordinary backspace
    expect(play.undoJump(p, after, null)).toBeNull();
    // a keystroke that stays inside its entry makes no jump
    expect(play.jumpOf(p, fresh(), play.typeLetter(p, fresh(), 'q'))).toBeNull();
    // a revealed letter is not cleared
    const shown = play.reveal(p, { ...before, sel: cells[first.len - 1]! }, 'letter').state;
    const afterShown = play.typeLetter(p, { ...shown, sel: cells[first.len - 1]! }, 'q');
    expect(play.undoJump(p, afterShown, { cell: cells[first.len - 1]!, dir: first.dir, at: afterShown.sel })!.g[cells[first.len - 1]!]).toBe(p.solution[cells[first.len - 1]!]);
  });
  it('words that are the same root plus a suffix are recognised', () => {
    for (const [a, b] of [['eat', 'eater'], ['rule', 'rules'], ['age', 'aged'], ['eye', 'eyes'], ['time', 'times'], ['rule', 'ruler']]) expect(sameRoot(a!, b!)).toBe(true);
    for (const [a, b] of [['eat', 'east'], ['tea', 'team'], ['yes', 'yes'], ['bat', 'batch'], ['sea', 'ocean']]) expect(sameRoot(a!, b!)).toBe(false);
  });
  it('tapping the selected cell switches direction; another cell moves the cursor; a block does nothing', () => {
    const s = fresh();
    expect(play.tapCell(p, s, s.sel).dir).toBe(1);
    expect(play.tapCell(p, play.tapCell(p, s, s.sel), s.sel).dir).toBe(0);
    const other = [...p.solution].findIndex((c, i) => c !== '#' && i !== s.sel);
    expect(play.tapCell(p, s, other).sel).toBe(other);
    const block = [...p.solution].findIndex((c) => c === '#');
    expect(block >= 0 ? play.tapCell(p, s, block) : s).toBe(s);
    expect(play.toggleDir(s).dir).toBe(1);
  });
  it('arrows turn first, then move over blocks and stop at the edge', () => {
    const s = fresh(); // across
    const down = play.arrow(p, s, 1, 0);
    expect(down.dir).toBe(1);
    expect(down.sel).toBe(s.sel);
    expect(play.arrow(p, down, 1, 0).sel).toBeGreaterThan(s.sel);
    let edge = down;
    for (let i = 0; i < 7; i++) edge = play.arrow(p, edge, -1, 0);
    expect(Math.floor(edge.sel / SIZE)).toBe(0);
    for (let i = 0; i < 7; i++) edge = play.arrow(p, { ...edge, dir: 0 }, 0, 1);
    expect(p.solution[edge.sel]).not.toBe('#');
  });
  it('previous / next clue wraps around and lands on the first empty cell', () => {
    const n = p.entries.length;
    let s = play.selectEntry(p, fresh(), 0);
    s = play.stepClue(p, s, -1);
    expect(play.currentEntry(p, s)).toBe(n - 1);
    expect(play.currentEntry(p, play.stepClue(p, s, 1))).toBe(0);
    expect(p.entries[play.currentEntry(p, s)]!.dir).toBe(s.dir);
  });
  it('check marks wrong letters, spares right ones, and costs one hint per use', () => {
    const cells = play.entryCells(p, 0);
    const wrong = first.answer[0] === 'q' ? 'z' : 'q';
    let s = play.selectEntry(p, fresh(), 0);
    expect(play.check(p, s, 'word').state).toBe(s); // nothing typed: free
    s = play.typeLetter(p, s, wrong);
    s = play.typeLetter(p, s, first.answer[1]!);
    const r = play.check(p, s, 'word');
    expect(r.wrong).toBe(1);
    expect(r.checked).toBe(2);
    expect(r.state.f[cells[0]!]).toBe('x');
    expect(r.state.f[cells[1]!]).toBe('.');
    expect(r.state.hints).toBe(1);
    // editing the cell clears the mark
    const fixed = play.typeLetter(p, { ...r.state, sel: cells[0]! }, first.answer[0]!);
    expect(fixed.f[cells[0]!]).toBe('.');
    expect(play.check(p, s, 'grid').wrong).toBe(1);
    expect(play.check(p, s, 'cell').checked).toBe(0); // cursor sits on an empty cell
  });
  it('reveal fills and locks, charging one hint per new letter', () => {
    const s = play.selectEntry(p, fresh(), 0);
    const a = play.reveal(p, s, 'letter');
    expect(a.revealed).toBe(1);
    expect(a.state.hints).toBe(1);
    expect(play.reveal(p, a.state, 'letter').state).toBe(a.state); // already shown: free
    const w = play.reveal(p, a.state, 'word');
    expect(w.revealed).toBe(first.len - 1);
    expect(w.state.hints).toBe(first.len);
    expect(play.entryRight(p, w.state, 0)).toBe(true);
    for (const c of play.entryCells(p, 0)) expect(w.state.f[c]).toBe('r');
  });
  it('is complete exactly when every cell is right, and scoring follows', () => {
    let s = fresh();
    expect(game.isComplete(p, s)).toBe(false);
    for (let i = 0; i < 25; i++) if (p.solution[i] !== '#') s = { ...s, sel: i, g: s.g.slice(0, i) + p.solution[i] + s.g.slice(i + 1) };
    expect(game.isComplete(p, s)).toBe(true);
    const wrongOne = { ...s, g: s.g.replace(/[a-z]/, (m) => (m === 'q' ? 'z' : 'q')) };
    expect(game.isComplete(p, wrongOne)).toBe(false);
    expect(game.score(p, { ...s, moves: 21, hints: 2 })).toEqual({ solved: true, moves: 21, hints: 2 });
    expect(game.summary!(p, s)).toBe(`${s.g.replaceAll('#', '').length}/${s.g.replaceAll('#', '').length}`);
  });
  it('reveals can finish the puzzle', () => {
    let s = fresh();
    for (let i = 0; i < p.entries.length; i++) s = play.reveal(p, play.selectEntry(p, s, i), 'word').state;
    expect(game.isComplete(p, s)).toBe(true);
    expect(s.hints).toBe(s.g.replaceAll('#', '').length);
  });
  it('validate accepts good states and refuses damaged or foreign ones', () => {
    const s = fresh();
    expect(game.validate!(p, s)).toBe(true);
    const other = gen(99);
    expect(game.validate!(other, s) && other.solution.replace(/[^#]/g, '.') !== p.solution.replace(/[^#]/g, '.')).toBe(false);
    for (const bad of [null, 5, 'x', {}, { ...s, g: s.g.slice(1) }, { ...s, g: s.g.replaceAll('.', 'A') }, { ...s, sel: 99 }, { ...s, sel: -1 }, { ...s, dir: 2 }, { ...s, moves: -1 }, { ...s, hints: 1.5 }, { ...s, f: 'z'.repeat(25) }]) {
      expect(game.validate!(p, bad)).toBe(false);
    }
    const blockCell = [...p.solution].findIndex((c) => c === '#');
    if (blockCell >= 0) expect(game.validate!(p, { ...s, sel: blockCell })).toBe(false);
  });
  it('state stays tiny', () => {
    expect(JSON.stringify(solve(fresh())).length).toBeLessThan(300);
  });
  it('share carries the time and the hint count (the shell adds the day or seed)', () => {
    const s = solve({ ...fresh(), hints: 0 });
    expect(game.share(p, s, { mode: 'daily', day: '2026-12-08', seed: 1, variant: 'mini', timeMs: 161_000 })).toMatch(/^2:41 · No hints\n/);
    expect(game.share(p, { ...s, hints: 3 }, { mode: 'random', seed: 48213, variant: 'mini', timeMs: 59_000 })).toMatch(/^0:59 · 3 hints\n/);
    expect(game.share(p, { ...s, hints: 1 }, { mode: 'random', seed: 5, variant: 'mini', timeMs: 5000 })).toContain(' · 1 hint\n');
    const rev = play.reveal(p, play.selectEntry(p, fresh(), 0), 'letter').state;
    expect(game.share(p, solve(rev), { mode: 'random', seed: 5, variant: 'mini', timeMs: 5000 })).toContain('🟨');
  });
});

describe('clue bank', () => {
  const BANK = bank as unknown as Record<string, string[]>;
  const entries = Object.entries(BANK);

  /** Crude stem: one plain suffix off, then a silent e (seals/sealed -> seal, bone/bony/bones -> bon). */
  const SUFFIXES = ['ing', 'ly', 'es', 'ed', 'er', 's', 'y'];
  function stem(word: string): string {
    let w = word.toLowerCase();
    for (const suf of SUFFIXES) {
      if (w.endsWith(suf) && w.length - suf.length >= 2) {
        w = w.slice(0, -suf.length);
        break;
      }
    }
    return w.length > 2 && w.endsWith('e') ? w.slice(0, -1) : w;
  }

  it('every word has two clues of 1-45 characters', () => {
    for (const [w, clues] of entries) {
      expect(clues, w).toHaveLength(2);
      for (const c of clues) expect(c.length > 0 && c.length <= 45, `${w}: ${c}`).toBe(true);
    }
  });

  it('no clue uses a word with the same stem as its answer (Sealed marks for SEALS, fish bones for BONY)', () => {
    const bad: string[] = [];
    for (const [w, clues] of entries) {
      for (const c of clues) {
        for (const token of c.toLowerCase().match(/[a-z]+/g) ?? []) if (token.length >= 3 && stem(token) === stem(w)) bad.push(`${w}: ${c}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('a word and its own inflection never share a clue (CAN / CANS: "Is able to")', () => {
    const bad: string[] = [];
    for (const [a, ca] of entries) {
      for (const [b, cb] of entries) {
        if (a < b && (sameRoot(a, b) || sameRoot(b, a) || stem(a) === stem(b)) && ca.some((c) => cb.includes(c))) bad.push(`${a}/${b}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('no clue text belongs to two different answers', () => {
    const owner = new Map<string, string>();
    const bad: string[] = [];
    for (const [w, clues] of entries) {
      for (const c of clues) {
        const other = owner.get(c.toLowerCase());
        if (other !== undefined) bad.push(`${JSON.stringify(c)}: ${other}/${w}`);
        owner.set(c.toLowerCase(), w);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe.each([
  ['midi', 7, MIDI, 20],
  ['maxi', 9, MAXI, 24],
] as const)('the bigger grid %s', (variant, size, set, maxBlocks) => {
  it('every pattern is valid', () => {
    for (const p of set) {
      expect(patternProblem(p, size), p).toBeNull();
      expect([...p].filter((c) => c === '#').length).toBeLessThanOrEqual(maxBlocks);
    }
  });
  it('1,000 seeds yield valid, fully clued grids, quickly, from every pattern', { timeout: 120_000 }, () => {
    game.generate(1, variant);
    const used = new Set<string>();
    const bad: string[] = [];
    let worst = 0;
    let long = 0;
    let sly = 0;
    let clues = 0;
    for (const seed of SEEDS_1000) {
      const t = performance.now();
      const p = game.generate(seed, variant);
      worst = Math.max(worst, performance.now() - t);
      used.add(set[p.pattern] as string);
      const pr = problems(p, set, size, maxBlocks);
      if (pr.length) bad.push(`${seed}: ${pr.join('; ')}`);
      if (p.entries.some((e) => e.len >= 6)) long++;
      for (const e of p.entries) {
        clues++;
        if (clueOf(e.answer)![1] === e.clue) sly++;
      }
    }
    expect(bad).toEqual([]);
    expect(used.size).toBe(new Set(set).size);
    console.log(`crossword ${variant}: slowest ${worst.toFixed(1)} ms, ${long} of 1,000 with a word of 6 or 7, ${Math.round((100 * sly) / clues)}% tricky clues`);
    expect(worst).toBeLessThan(400);
    expect(long).toBeGreaterThan(400);
    if (variant === 'maxi') expect(sly).toBe(clues);
    else expect(sly / clues).toBeGreaterThan(0.5);
  });
  it('is deterministic, plays to the end, and round-trips its state', () => {
    const p = game.generate(48213, variant);
    expect(game.generate(48213, variant)).toEqual(p);
    let s = game.initialState(p);
    expect(s.g).toHaveLength(size * size);
    expect(game.validate!(p, JSON.parse(JSON.stringify(s)))).toBe(true);
    expect(game.validate!(gen(48213), s)).toBe(false); // a mini's save is not a 7x7's
    for (let i = 0; i < p.solution.length; i++) {
      if (p.solution[i] !== '#') s = play.typeLetter(p, { ...s, sel: i }, p.solution[i] as string);
    }
    expect(game.isComplete(p, s)).toBe(true);
    expect(game.share(p, s, { mode: 'random', seed: 48213, variant, timeMs: 5000 }).split('\n').filter((l) => /[⬛🟩]/u.test(l))).toHaveLength(size);
  });
});

describe('dailies at 7x7', () => {
  it('a year of them repeats a grid a handful of times at most', { timeout: 60_000 }, () => {
    const grids = new Set<string>();
    for (let d = 0; d < 365; d++) grids.add(game.generate(dailySeed('crossword', new Date(Date.UTC(2027, 0, 1 + d)).toISOString().slice(0, 10)), 'midi').solution);
    expect(grids.size).toBeGreaterThanOrEqual(358);
  });
});

describe('the long words', () => {
  it('are six or seven letters, not in the short bank, with two different clues that do not give the word away', () => {
    const long = longBank as unknown as Record<string, [string, string]>;
    expect(Object.keys(long).length).toBeGreaterThan(800);
    for (const [w, pair] of Object.entries(long)) {
      expect(w).toMatch(/^[a-z]{6,7}$/);
      expect(w in bank, w).toBe(false);
      expect(pair, w).toHaveLength(2);
      expect(pair[0], w).not.toBe(pair[1]);
      for (const c of pair) {
        expect(c.length, `${w}: ${c}`).toBeLessThanOrEqual(52);
        expect(c.toLowerCase().includes(w), `${w}: ${c}`).toBe(false);
      }
    }
  });
});
