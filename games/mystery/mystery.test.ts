import { describe, expect, it } from 'vitest';
import { accuse, autoCrossed, cellIndex, closedUnsolved, freshState, shown, tapCell, ticks, toggleUsed, undo, UNDO_CAP, useHint } from './board';
import { ITEMS, ROOMS, SETTINGS, SUSPECTS } from './data';
import { clueKind, generate, lastBuild, namedTooSoon, VARIANTS } from './generate';
import game from './index';
import { solve, fromSolution } from './solver';
import type { Dims } from './solver';
import type { AlibiPuzzle, Clue, ClueKind } from './types';

declare const performance: { now(): number };
declare const console: { log(...a: unknown[]): void };

const SEEDS = 1000;
const seedAt = (i: number) => 10000 + ((i * 7919 + 13) % 89999);
const dimsOf = (p: AlibiPuzzle): Dims => ({ n: p.n, k: p.cats.length, time: p.timeCat });

/** An independent reading of every clue against a solution[c-1][suspect] = value table (no solver code). */
function holdsIn(p: AlibiPuzzle, cl: Clue, sol: number[][]): boolean {
  const person = (r: number): number => (r >> 3 === 0 ? r & 7 : sol[(r >> 3) - 1]!.indexOf(r & 7));
  const time = (r: number): number => (r >> 3 === p.timeCat ? r & 7 : sol[p.timeCat - 1]![person(r)]!);
  switch (cl.t) {
    case 'eq':
      return person(cl.a) === person(cl.b);
    case 'ne':
      return person(cl.a) !== person(cl.b);
    case 'before':
      return time(cl.a) < time(cl.b);
    case 'gap':
      return time(cl.b) - time(cl.a) === cl.k;
    case 'lt':
      return time(cl.a) < cl.k;
    case 'gt':
      return time(cl.a) > cl.k;
    case 'either':
      return person(cl.a) === person(cl.b) || person(cl.a) === person(cl.c);
    case 'nor':
      return person(cl.a) !== person(cl.b) && person(cl.a) !== person(cl.c);
  }
}

function perms(n: number): number[][] {
  const out: number[][] = [];
  const rec = (cur: number[], rest: number[]) => {
    if (!rest.length) return void out.push(cur);
    rest.forEach((x, i) => rec([...cur, x], rest.filter((_, j) => j !== i)));
  };
  rec([], Array.from({ length: n }, (_, i) => i));
  return out;
}

/** Brute force over every possible case file: how many satisfy all the clues? */
function bruteCount(p: AlibiPuzzle, clues: Clue[]): number {
  clues = [...p.given, ...clues];
  const ps = perms(p.n);
  let count = 0;
  const rec = (c: number, sol: number[][]) => {
    if (c === p.cats.length) {
      if (clues.every((cl) => holdsIn(p, cl, sol))) count++;
      return;
    }
    for (const q of ps) rec(c + 1, [...sol, q]);
  };
  rec(0, []);
  return count;
}

describe('authored data', () => {
  it('has the required pools', () => {
    expect(SETTINGS.length).toBeGreaterThanOrEqual(8);
    expect(SUSPECTS.length).toBeGreaterThanOrEqual(30);
    expect(ROOMS.length).toBeGreaterThanOrEqual(16);
    expect(ITEMS.length).toBeGreaterThanOrEqual(16);
    expect(new Set(SUSPECTS.map((s) => s.name)).size).toBe(SUSPECTS.length);
    expect(new Set(SUSPECTS.map((s) => s.emoji)).size).toBe(SUSPECTS.length);
    for (const s of SUSPECTS) expect(s.trait).toMatch(/^[a-z]+$/);
    expect(new Set([...ROOMS, ...ITEMS].map((x) => x.emoji)).size).toBe(ROOMS.length + ITEMS.length);
    expect(new Set(ROOMS.map((x) => x.name)).size).toBe(ROOMS.length);
    expect(new Set(ITEMS.map((x) => x.name)).size).toBe(ITEMS.length);
    for (const st of SETTINGS) expect(ROOMS.filter((r) => !st.noRooms.includes(r.name)).length).toBeGreaterThanOrEqual(5);
  });
});

describe.each(Object.keys(VARIANTS))('generator: %s', (variant) => {
  const cfg = VARIANTS[variant]!;

  it('is deterministic: the same seed gives a deep-equal puzzle', () => {
    for (let i = 0; i < 25; i++) {
      const seed = seedAt(i);
      expect(generate(seed, variant)).toEqual(generate(seed, variant));
    }
    expect(JSON.stringify(generate(4242, variant))).toBe(JSON.stringify(generate(4242, variant)));
    expect(generate(1, variant)).not.toEqual(generate(2, variant));
  });

  it(`builds valid, unique, minimal cases across ${SEEDS} seeds`, { timeout: 280_000 }, () => {
    const times: number[] = [];
    const sizes = new Set<number>();
    const seen = new Set<ClueKind>();
    let withNegative = 0;
    let fallbacks = 0;
    let retried = 0;
    for (let i = 0; i < SEEDS; i++) {
      const seed = seedAt(i);
      const t0 = performance.now();
      const p = generate(seed, variant);
      times.push(performance.now() - t0);
      if (lastBuild.fallback) fallbacks++;
      if (lastBuild.attempts > 1) retried++;
      const d = dimsOf(p);
      sizes.add(p.clues.length);

      expect(p.n).toBe(cfg.n);
      expect(p.cats.length).toBe(cfg.k);
      expect(p.seed).toBe(seed);
      // each category is a bijection suspect <-> value
      for (const row of p.solution) expect([...row].sort()).toEqual(Array.from({ length: p.n }, (_, x) => x));
      expect(new Set(p.suspects.map((s) => s.name)).size).toBe(p.n);
      expect(new Set(p.suspects.map((s) => s.emoji)).size).toBe(p.n);
      for (const cat of p.cats) expect(new Set(cat.values.map((v) => v.name)).size).toBe(p.n);

      // every clue, and every fact the crime line gives, is true in the solution
      for (const cl of [...p.clues, ...p.given]) expect(holdsIn(p, cl, p.solution), `${seed}: ${cl.text}`).toBe(true);
      expect(p.given.length).toBe(1);
      expect(p.crimeCats.length).toBe(2);

      // exactly one solution (crime line included), and it is the intended one
      const all = solve(d, [...p.given, ...p.clues], 2);
      expect(all.complete).toBe(true);
      expect(all.count, `seed ${seed} not unique`).toBe(1);
      const truth = fromSolution(d, p.solution);
      expect(all.solutions[0]!.val).toEqual(truth.val);

      // no redundant clue: dropping any one lets a second solution in, even with the crime line known
      for (let j = 0; j < p.clues.length; j++) {
        const rest = [...p.given, ...p.clues.filter((_, x) => x !== j)];
        expect(solve(d, rest, 2).count, `seed ${seed}: clue ${j} is redundant`).toBeGreaterThanOrEqual(2);
      }

      // the crime line singles out the culprit: they are the only suspect holding every value it states
      const holders = [...Array(p.n).keys()].filter((s) => p.crimeCats.every((c) => p.solution[c - 1]![s] === p.solution[c - 1]![p.culprit]));
      expect(holders).toEqual([p.culprit]);
      for (const c of p.crimeCats) expect(p.crime.toLowerCase()).toContain(p.cats[c - 1]!.values[p.solution[c - 1]![p.culprit]!]!.name.toLowerCase());
      // ...and no clue merely repeats it (a clue that restates the crime line would be redundant, checked above)
      // ...and the culprit cannot be named from the crime line plus one clue (easy) or any two clues (normal, hard)
      expect(namedTooSoon(d, p.given, p.clues, p.culprit, cfg.nameSize), `seed ${seed}: culprit named too soon`).toBe(false);
      expect(p.epilogue).toContain(p.suspects[p.culprit]!.name);

      // quality bar
      const kinds = p.clues.map(clueKind);
      for (const k of kinds) seen.add(k);
      if (kinds.some((k) => k === 'no' || k === 'linkedNo')) withNegative++;
      expect(kinds.filter((k) => k === 'yes').length).toBeLessThanOrEqual(cfg.yesCap);
      // nothing dressed up as a direct clue: a time bound must leave at least two possible hours
      for (const cl of p.clues) {
        if (cl.t === 'lt') expect(cl.k, `seed ${seed}: ${cl.text}`).toBeGreaterThanOrEqual(2);
        if (cl.t === 'gt') expect(p.n - 1 - cl.k, `seed ${seed}: ${cl.text}`).toBeGreaterThanOrEqual(2);
      }
      expect(kinds.filter((k) => k === 'no' || k === 'linkedNo').length).toBeGreaterThanOrEqual(cfg.negMin);
      expect(p.clues.length).toBeGreaterThanOrEqual(cfg.minClues);
      expect(p.clues.length).toBeLessThanOrEqual(cfg.maxClues);
      const reasoning = kinds.filter((k) => k !== 'yes' && k !== 'no').length;
      expect(reasoning).toBeGreaterThanOrEqual(p.clues.length - Math.ceil(p.clues.length * cfg.maxDirect));
      if (variant !== 'easy') expect(p.timeCat).toBeGreaterThan(0);
      if (p.timeCat > 0) for (const v of p.cats[p.timeCat - 1]!.values) expect(v.short).toMatch(/^\d{1,2} [ap]m$/);
      for (const cl of p.clues) {
        expect(cl.text).toMatch(/^[A-Z].*[.]$/);
        expect(cl.text).not.toMatch(/undefined|NaN|\s{2}/);
      }
    }
    times.sort((a, b) => a - b);
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    const p99 = times[Math.floor(times.length * 0.99)]!;
    console.log(`${variant}: ${SEEDS} seeds, gen avg ${avg.toFixed(1)} ms, p99 ${p99.toFixed(0)} ms, max ${times[times.length - 1]!.toFixed(0)} ms, clue counts ${[...sizes].sort((a, b) => a - b).join('/')}, retried ${retried}, fallback ${fallbacks}`);
    // every kind of clue turns up somewhere, and negative clues are common, not freak events
    // (expert never simply places anybody, and hardly ever says where one person was not)
    const wanted: ClueKind[] = ['linked', 'linkedNo', 'order', 'either', 'nor', ...(variant === 'expert' ? [] : (['yes', 'no'] as const))];
    for (const k of wanted) expect(seen.has(k), `${variant}: no ${k} clue in ${SEEDS} seeds`).toBe(true);
    if (cfg.negMin > 0) expect(withNegative).toBe(SEEDS);
    expect(fallbacks).toBe(0);
    expect(avg).toBeLessThan(variant === 'expert' ? 400 : 150);
    expect(p99).toBeLessThan(1500);
  });
});

describe('the solver agrees with brute force over every possible case file', () => {
  it('easy and normal: exactly one file satisfies the clues, and dropping any clue admits another', () => {
    for (const variant of ['easy', 'normal']) {
      for (let i = 0; i < (variant === 'easy' ? 25 : 8); i++) {
        const p = generate(seedAt(i + 500), variant);
        expect(bruteCount(p, p.clues)).toBe(1);
        for (let j = 0; j < p.clues.length; j++) expect(bruteCount(p, p.clues.filter((_, x) => x !== j))).toBeGreaterThanOrEqual(2);
      }
    }
  }, 120_000);
  it('hard: one file satisfies the clues', () => {
    const p = generate(seedAt(77), 'hard');
    expect(bruteCount(p, p.clues)).toBe(1);
  }, 120_000);
});

describe('clue phrasing', () => {
  it('uses varied templates', () => {
    const skeletons = new Set<string>();
    for (let i = 0; i < 120; i++) {
      const p = generate(seedAt(i), i % 2 ? 'hard' : 'normal');
      for (const cl of p.clues) {
        let t = cl.text;
        for (const s of p.suspects) t = t.replaceAll(s.name, 'S');
        for (const c of p.cats) for (const v of c.values) t = t.replaceAll(v.name, 'V').replaceAll(v.name.toLowerCase(), 'v');
        skeletons.add(t);
      }
    }
    expect(skeletons.size).toBeGreaterThan(40);
  });
});

describe('snapshots pinned to genVersion', () => {
  const digest = (p: AlibiPuzzle) => ({ genVersion: game.genVersion, title: p.title, crime: p.crime, suspects: p.suspects.map((s) => s.name), solution: p.solution, culprit: p.culprit, clues: p.clues.map((c) => c.text), epilogue: p.epilogue });
  it.each([
    [1, 'easy'],
    [48213, 'normal'],
    [99999, 'hard'],
  ] as const)('seed %i %s', (seed, variant) => {
    expect(digest(generate(seed, variant))).toMatchSnapshot();
  });
});

describe('board rules', () => {
  const p = generate(48213, 'normal');
  const n = p.n;

  it('cycles blank, cross, tick, blank and counts moves', () => {
    let s = freshState(p);
    expect(s.marks).toBe('0'.repeat(p.cats.length * n * n));
    s = tapCell(p, s, 0, 1, 2);
    expect(shown(p, s, 0, 1, 2)).toBe(1);
    s = tapCell(p, s, 0, 1, 2);
    expect(shown(p, s, 0, 1, 2)).toBe(2);
    s = tapCell(p, s, 0, 1, 2);
    expect(shown(p, s, 0, 1, 2)).toBe(0);
    expect(s.moves).toBe(3);
    expect(game.score(p, s).moves).toBe(3);
  });

  it('a tick crosses the rest of its row and column in that block only, and undo restores', () => {
    let s = freshState(p);
    s = tapCell(p, tapCell(p, s, 1, 2, 1), 1, 2, 1); // cross, then tick
    for (let x = 0; x < n; x++) {
      if (x !== 1) expect(shown(p, s, 1, 2, x)).toBe(1);
      if (x !== 2) expect(shown(p, s, 1, x, 1)).toBe(1);
    }
    expect(autoCrossed(p, s, 1, 0, 1)).toBe(true);
    expect(shown(p, s, 0, 2, 1)).toBe(0); // other block untouched
    expect(shown(p, s, 1, 0, 0)).toBe(0); // other row and column untouched
    const ticked = s;
    s = undo(s); // back to the cross
    expect(shown(p, s, 1, 2, 1)).toBe(1);
    expect(shown(p, s, 1, 0, 1)).toBe(0);
    s = undo(s);
    expect(s.marks).toBe(freshState(p).marks);
    expect(undo(s)).toBe(s);
    expect(ticks(ticked)).toBe(1);
  });

  it('a cell crossed only by a tick goes straight to tick, and clearing the tick lifts the crosses', () => {
    let s = tapCell(p, tapCell(p, freshState(p), 0, 0, 0), 0, 0, 0);
    s = tapCell(p, s, 0, 0, 1); // implied cross -> tick
    expect(shown(p, s, 0, 0, 1)).toBe(2);
    s = tapCell(p, tapCell(p, s, 0, 0, 1), 0, 0, 0); // clear (0,1)... then (0,0)
    expect(ticks(s)).toBe(0);
  });

  it('caps the undo history', () => {
    let s = freshState(p);
    for (let i = 0; i < UNDO_CAP + 30; i++) s = tapCell(p, s, 0, 0, 0);
    expect(s.undo.length).toBe(UNDO_CAP);
    expect(JSON.stringify(s).length).toBeLessThan(5000);
  });

  it('hint reveals one true tick, is counted, repairs a wrong tick, and can be undone', () => {
    let s = freshState(p);
    const wrongV = (p.solution[0]![0]! + 1) % n;
    s = tapCell(p, tapCell(p, s, 0, 0, wrongV), 0, 0, wrongV); // a wrong tick in row 0
    const h = useHint(p, s)!;
    expect(h.state.hints).toBe(1);
    expect(shown(p, h.state, h.cell.b, h.cell.s, h.cell.v)).toBe(2);
    expect(p.solution[h.cell.b]![h.cell.s]).toBe(h.cell.v);
    expect(shown(p, h.state, 0, 0, wrongV)).toBe(1);
    expect(game.score(p, h.state).hints).toBe(1);
    const back = undo(h.state);
    expect(shown(p, back, 0, 0, wrongV)).toBe(2);
    expect(back.hints).toBe(1); // a hint stays counted
    // hints walk through the whole solution and then stop
    let t = freshState(p);
    for (let i = 0; i < n * p.cats.length; i++) t = useHint(p, t)!.state;
    expect(useHint(p, t)).toBeNull();
    for (let b = 0; b < p.cats.length; b++) for (let s2 = 0; s2 < n; s2++) expect(shown(p, t, b, s2, p.solution[b]![s2]!)).toBe(2);
  });

  it('accusations: right one solves, three wrong close the case, repeats and late accusations are ignored', () => {
    const innocent = [...Array(n).keys()].filter((x) => x !== p.culprit);
    let s = freshState(p);
    expect(game.isComplete(p, s)).toBe(false);
    s = accuse(p, s, innocent[0]!);
    expect(s.wrong).toEqual([innocent[0]]);
    expect(accuse(p, s, innocent[0]!)).toBe(s);
    expect(game.score(p, s).hints).toBe(1); // wrong accusations fold into hints
    s = accuse(p, accuse(p, s, innocent[1]!), innocent[2]!);
    expect(closedUnsolved(s)).toBe(true);
    expect(game.isComplete(p, s)).toBe(true);
    expect(game.score(p, s)).toEqual({ solved: false, moves: 0, hints: 3 });
    expect(accuse(p, s, p.culprit)).toBe(s);

    const won = accuse(p, accuse(p, freshState(p), innocent[0]!), p.culprit);
    expect(won.solved).toBe(true);
    expect(game.isComplete(p, won)).toBe(true);
    expect(game.score(p, won)).toEqual({ solved: true, moves: 0, hints: 1 });
  });

  it('strikes clues as used', () => {
    let s = toggleUsed(freshState(p), 3);
    s = toggleUsed(s, 1);
    expect(s.used).toEqual([1, 3]);
    expect(toggleUsed(s, 3).used).toEqual([1]);
  });

  it('validate accepts real states and rejects damaged ones', () => {
    const ok = tapCell(p, freshState(p), 0, 0, 0);
    expect(game.validate!(p, JSON.parse(JSON.stringify(ok)))).toBe(true);
    for (const bad of [null, 5, {}, { ...ok, marks: 'x' }, { ...ok, marks: ok.marks + '0' }, { ...ok, wrong: [99] }, { ...ok, used: [999] }, { ...ok, undo: [[1e9]] }, { ...ok, solved: 'yes' }]) {
      expect(game.validate!(p, bad)).toBe(false);
    }
  });

  it('share text', () => {
    const solved = { ...freshState(p), solved: true, wrong: [0, 1] };
    const ctx = { mode: 'daily' as const, day: '2026-12-08', seed: 1, variant: 'normal', timeMs: 187_000 };
    expect(game.share(p, solved, ctx)).toBe('Solved in 3:07, 2 wrong accusations');
    expect(game.share(p, { ...solved, wrong: [] }, { ...ctx, mode: 'random', seed: 48213 })).toBe('Solved in 3:07, 0 wrong accusations');
    expect(game.share(p, { ...solved, wrong: [2] }, ctx)).toContain('1 wrong accusation');
    expect(game.share(p, { ...freshState(p), wrong: [0, 1, 2] }, ctx)).toContain('unsolved');
  });

  it('summary and cell index stay in range', () => {
    expect(game.summary!(p, freshState(p))).toBe(`0/${n * p.cats.length}`);
    expect(cellIndex(p, p.cats.length - 1, n - 1, n - 1)).toBe(p.cats.length * n * n - 1);
  });
});

describe('hints skip what the player has already worked out', () => {
  const p = generate(48213, 'normal');
  const n = p.n;

  it('does not reveal a square whose row has been crossed down to one', () => {
    let s = freshState(p);
    const v0 = p.solution[0]![0]!;
    for (let v = 0; v < n; v++) if (v !== v0) s = tapCell(p, s, 0, 0, v); // cross every other square of row 0, tick nothing
    const h = useHint(p, s)!;
    expect(`${h.cell.b}-${h.cell.s}`).not.toBe('0-0');
    expect(p.solution[h.cell.b]![h.cell.s]).toBe(h.cell.v);
    expect(shown(p, h.state, h.cell.b, h.cell.s, h.cell.v)).toBe(2);
  });

  it('does not reveal a square whose column has been crossed down to one', () => {
    let s = freshState(p);
    const v0 = p.solution[0]![0]!;
    for (let r = 1; r < n; r++) s = tapCell(p, s, 0, r, v0);
    const h = useHint(p, s)!;
    expect(`${h.cell.b}-${h.cell.s}`).not.toBe('0-0');
  });

  it('falls back to a worked-out square when nothing else is left', () => {
    let s = freshState(p);
    for (let b = 0; b < p.cats.length; b++) for (let r = 0; r < n; r++) for (let v = 0; v < n; v++) if (v !== p.solution[b]![r]) s = tapCell(p, s, b, r, v);
    const h = useHint(p, s)!; // every row is crossed down to one, so any answer is "worked out"
    expect(p.solution[h.cell.b]![h.cell.s]).toBe(h.cell.v);
  });

  it('starts in the block the player is working in', () => {
    const h = useHint(p, freshState(p), 2)!;
    expect(h.cell.b).toBe(2);
    expect(useHint(p, freshState(p))!.cell.b).toBe(0);
  });
});

describe('generated English', () => {
  it('uses the right verb, preposition and punctuation', () => {
    const hotel = SETTINGS.find((s) => s.plural)!;
    expect(hotel.loot).toContain('pearls');
    for (const st of SETTINGS) for (const line of [st.loot, st.coda, st.scene, st.title]) expect(line).not.toMatch(/[‘’“”]/);
    let terrace = 0;
    let pearls = 0;
    for (let i = 0; i < 300; i++) {
      const p = generate(seedAt(i), ['easy', 'normal', 'hard'][i % 3]!);
      const all = [p.crime, p.epilogue, ...p.clues.map((c) => c.text)];
      for (const t of all) {
        expect(t).not.toMatch(/\bin the Terrace\b/);
        expect(t).not.toMatch(/\b(pearls was|pearls vanished was)\b/);
        expect(t).not.toMatch(/all evening/);
        expect(t).not.toMatch(/[‘’“”]/);
        if (/\bon the Terrace\b/.test(t)) terrace++;
      }
      if (p.settingId === 'hotel') {
        pearls++;
        expect(p.crime).toMatch(/^The bride's pearls (were stolen|were taken|vanished)/);
      }
    }
    expect(terrace).toBeGreaterThan(0);
    expect(pearls).toBeGreaterThan(0);
  }, 60_000);

  it('time headers are short, midnight and noon included', () => {
    const times = new Set<string>();
    for (let i = 0; i < 250; i++) {
      const p = generate(seedAt(i), 'hard');
      if (p.timeCat) for (const v of p.cats[p.timeCat - 1]!.values) times.add(`${v.name}=${v.short}`);
    }
    expect(times.has('midnight=12 am')).toBe(true);
    expect(times.has('noon=12 pm')).toBe(true);
    for (const t of times) expect(t.split('=')[1]).toMatch(/^\d{1,2} [ap]m$/);
  }, 120_000);
});
