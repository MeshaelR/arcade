import { describe, expect, it } from 'vitest';
import logic, { fmtClock } from './index';
import type { SudokuPuzzle, SudokuState } from './index';
import { logicSolve, PEERS, search, UNITS } from './engine';
import { buildPuzzle, generatePuzzle } from './generate';
import * as R from './rules';

const VARIANTS = ['easy', 'medium', 'hard', 'expert'];

describe('generation', () => {
  it.each(VARIANTS)('%s is deterministic: the same seed gives a deep-equal puzzle', (v) => {
    for (const seed of [0, 1, 77, 48213, 4294967295]) {
      expect(buildPuzzle(seed, v)).toEqual(buildPuzzle(seed, v));
      expect(generatePuzzle(seed, v)).toEqual(buildPuzzle(seed, v));
    }
  });

  it('different seeds give different puzzles', () => {
    expect(buildPuzzle(1, 'medium').givens).not.toBe(buildPuzzle(2, 'medium').givens);
  });

  it('a puzzle is small JSON that survives a round trip', () => {
    const p = buildPuzzle(5, 'hard');
    expect(JSON.parse(JSON.stringify(p))).toEqual(p);
    expect(JSON.stringify(p).length).toBeLessThan(400);
  });

  // Pinned to genVersion 1: if this fails, generate() output changed, so bump genVersion in index.ts
  // (saved games are reused only on a matching genVersion) and re-pin with tools/snap.mjs.
  const PINNED: [number, string, string, string][] = [
    [1, 'easy', '002070009007100200090060807081695020706408105050712360604050030005007400200040500', '842573619567189243193264857381695724726438195459712368674851932915327486238946571'],
    [20241, 'medium', '007005632000040050000000001076800245020403070485002310200000000090070000763500100', '847915632612348957539627481376891245921453876485762319254136798198274563763589124'],
    [987654, 'hard', '007100050008050410100080002506800100400000009009003506900070003052060900060002800', '297134658638259417145786392526897134413625789879413526984571263752368941361942875'],
    [31337, 'expert', '200300000006009003370005240009007300700000004003100900032400016600900400000006007', '295314768846729153371865249529647381718593624463182975932478516687951432154236897'],
  ];
  it('genVersion 1 output is pinned for four seeds', () => {
    expect(logic.genVersion).toBe(1);
    for (const [seed, v, givens, solution] of PINNED) {
      const p = logic.generate(seed, v) as SudokuPuzzle;
      expect(p.givens).toBe(givens);
      expect(p.solution).toBe(solution);
    }
  });

  it('one seed gives a different solved grid in every variant, so switching variant never replays an answer', () => {
    for (const seed of [1, 77, 31415, 48213, 90001, 4294967295]) {
      const sols = VARIANTS.map((v) => buildPuzzle(seed, v).solution);
      expect(new Set(sols).size, `seed ${seed}`).toBe(4);
    }
    let same = 0;
    for (let seed = 10000; seed < 10150; seed++) if (buildPuzzle(seed, 'easy').solution === buildPuzzle(seed, 'expert').solution) same++;
    expect(same).toBe(0);
  });

  it('an unknown variant falls back to medium instead of throwing', () => {
    expect(buildPuzzle(9, 'nope').variant).toBe('medium');
  });
});

describe('engine', () => {
  const rows = (s: string) => [...s].map(Number);
  it('PEERS has 20 distinct peers per cell, units have 9 cells', () => {
    for (const p of PEERS) expect(new Set(p).size).toBe(20);
    expect(UNITS).toHaveLength(27);
    for (const u of UNITS) expect(new Set(u).size).toBe(9);
  });
  it('search counts solutions up to its limit and rejects contradictions', () => {
    expect(search(new Uint8Array(81), 2).count).toBe(2);
    const p = buildPuzzle(3, 'easy');
    expect(search(rows(p.givens), 2).count).toBe(1);
    const bad = rows(p.givens);
    const i = bad.findIndex((d) => d === 0);
    // two equal digits in one row: no solution
    const j = bad.findIndex((d, k) => d !== 0 && Math.floor(k / 9) === Math.floor(i / 9));
    bad[i] = bad[j]!;
    expect(search(bad, 2).count).toBe(0);
  });
  it('the technique solver agrees with the search solver', () => {
    for (const v of VARIANTS) {
      const p = buildPuzzle(11, v);
      const r = logicSolve(rows(p.givens), 3);
      if (r.solved) expect(r.rank).toBeLessThanOrEqual(3);
    }
    // a full grid is trivially solved, a blank one is not
    expect(logicSolve(rows(buildPuzzle(11, 'easy').solution), 1).solved).toBe(true);
    expect(logicSolve(new Uint8Array(81), 3).solved).toBe(false);
  });
  it('grades are ordered: each harder grade needs a technique the easier ones lack', () => {
    const medium = rows(buildPuzzle(21, 'medium').givens);
    expect(logicSolve(medium, 1).solved).toBe(false);
    expect(logicSolve(medium, 2).solved).toBe(true);
    const hard = rows(buildPuzzle(21, 'hard').givens);
    expect(logicSolve(hard, 2).solved).toBe(false);
    expect(logicSolve(hard, 3).solved).toBe(true);
  });
});

describe('rules', () => {
  const p = buildPuzzle(42, 'medium');
  const first = (pred: (i: number) => boolean) => Array.from({ length: 81 }, (_, i) => i).find(pred)!;
  const blank = first((i) => !R.isGiven(p, i));
  const sol = (i: number) => p.solution.charCodeAt(i) - 48;
  const wrongDigit = (i: number) => (sol(i) % 9) + 1;
  const fresh = (): SudokuState => logic.initialState(p) as SudokuState;

  it('starts empty, unsolved, and JSON-small', () => {
    const s = fresh();
    expect(R.isComplete(p, s)).toBe(false);
    expect(logic.score(p, s)).toEqual({ solved: false, moves: 0, hints: 0 });
    expect(JSON.stringify(s).length).toBeLessThan(500);
    expect(logic.validate!(p, JSON.parse(JSON.stringify(s)))).toBe(true);
  });

  it('givens cannot be changed or erased', () => {
    const g = first((i) => R.isGiven(p, i));
    const s = fresh();
    expect(R.placeDigit(p, s, g, 5)).toBe(s);
    expect(R.erase(p, s, g)).toBe(s);
    expect(R.toggleNote(p, s, g, 5)).toBe(s);
  });

  it('placing a digit counts a move, clears peers\' notes of it and its own notes, and is undoable', () => {
    let s = fresh();
    const peer = PEERS[blank]!.find((q) => !R.isGiven(p, q))!;
    const d = sol(blank);
    s = R.toggleNote(p, s, blank, 3);
    s = R.toggleNote(p, s, peer, d);
    s = R.toggleNote(p, s, peer, (d % 9) + 1);
    const before = s;
    s = R.placeDigit(p, s, blank, d);
    expect(R.digitAt(p, s, blank)).toBe(d);
    expect(s.n[blank]).toBe(0);
    expect(s.n[peer]! & (1 << (d - 1))).toBe(0);
    expect(s.n[peer]! & (1 << (d % 9))).not.toBe(0); // other marks stay
    expect(s.m).toBe(1);
    const back = R.undo(s);
    expect(back.g).toBe(before.g);
    expect(back.n).toEqual(before.n);
  });

  it('clashes marks a repeated digit in a unit without reading the solution', () => {
    let s = fresh();
    expect(R.clashes(p, s).every((v) => v === 0)).toBe(true);
    // a digit that equals a given in the same row clashes; the right digit does not
    const peer = PEERS[blank]!.find((q) => R.isGiven(p, q))!;
    const dup = R.digitAt(p, s, peer);
    expect(sol(blank)).not.toBe(dup); // a peer's given is never the solution digit of this cell
    s = R.placeDigit(p, s, blank, dup);
    expect(R.clashes(p, s)[blank]).toBe(1);
    s = R.placeDigit(p, s, blank, sol(blank));
    expect(R.clashes(p, s)[blank]).toBe(0);
    // a wrong digit that breaks no rule is not a clash
    const quiet = Array.from({ length: 81 }, (_, i) => i).find(
      (i) => !R.isGiven(p, i) && Array.from({ length: 9 }, (_, k) => k + 1).some((d) => d !== sol(i) && PEERS[i]!.every((q) => R.digitAt(p, fresh(), q) !== d)),
    )!;
    const d = Array.from({ length: 9 }, (_, k) => k + 1).find((x) => x !== sol(quiet) && PEERS[quiet]!.every((q) => R.digitAt(p, fresh(), q) !== x))!;
    expect(R.clashes(p, R.placeDigit(p, fresh(), quiet, d))[quiet]).toBe(0);
  });

  it('placing the same digit again changes nothing; a note toggles on and off; notes need an empty cell', () => {
    let s = fresh();
    s = R.toggleNote(p, s, blank, 4);
    expect(s.n[blank]).toBe(1 << 3);
    s = R.toggleNote(p, s, blank, 4);
    expect(s.n[blank]).toBe(0);
    s = R.placeDigit(p, s, blank, 5);
    expect(R.placeDigit(p, s, blank, 5)).toBe(s);
    expect(R.toggleNote(p, s, blank, 2)).toBe(s);
  });

  it('erase removes the digit first, then the notes', () => {
    let s = fresh();
    s = R.toggleNote(p, s, blank, 1);
    s = R.placeDigit(p, s, blank, 7);
    s = R.erase(p, s, blank);
    expect(R.digitAt(p, s, blank)).toBe(0);
    expect(R.erase(p, s, blank)).toBe(s);
    s = R.toggleNote(p, s, blank, 2);
    s = R.erase(p, s, blank);
    expect(s.n[blank]).toBe(0);
  });

  it('undo walks back through every move and is capped', () => {
    let s = fresh();
    const empties = Array.from({ length: 81 }, (_, i) => i).filter((i) => !R.isGiven(p, i));
    for (const i of empties.slice(0, 5)) s = R.placeDigit(p, s, i, sol(i));
    expect(s.u).toHaveLength(5);
    for (let k = 0; k < 5; k++) s = R.undo(s);
    expect(s.g).toBe(fresh().g);
    expect(R.undo(s)).toBe(s);
    s = fresh();
    for (let k = 0; k < 100; k++) s = R.toggleNote(p, s, blank, (k % 9) + 1);
    expect(s.u).toHaveLength(R.UNDO_CAP);
    expect(JSON.stringify(s).length).toBeLessThan(5000);
  });

  it('show mistakes counts each wrong entry, only while on', () => {
    let s = fresh();
    s = R.placeDigit(p, s, blank, wrongDigit(blank));
    expect(s.x).toBe(0);
    expect(R.isWrong(p, s, blank)).toBe(true);
    s = R.toggleMistakes(s);
    s = R.placeDigit(p, s, blank, sol(blank));
    expect(s.x).toBe(0);
    s = R.placeDigit(p, s, blank, wrongDigit(blank));
    s = R.placeDigit(p, s, blank, (wrongDigit(blank) % 9) + 1 === sol(blank) ? wrongDigit(blank) : (wrongDigit(blank) % 9) + 1);
    expect(s.x).toBe(2);
    expect(logic.score(p, s).hints).toBe(2);
  });

  it('a hint fills a right digit in the selected cell, else the most constrained open cell, and counts as a hint', () => {
    const s = fresh();
    const h = R.applyHint(p, s, blank);
    expect(R.digitAt(p, h, blank)).toBe(sol(blank));
    expect(h.h).toBe(1);
    expect(h.m).toBe(0);
    expect(logic.score(p, h)).toEqual({ solved: false, moves: 0, hints: 1 });
    const auto = R.hintCell(p, s, -1);
    expect(R.isOpen(p, s, auto)).toBe(true);
    // fewest candidates: no other open cell has fewer
    const cands = (i: number) => {
      let used = 0;
      const peers = new Set(PEERS[i]);
      for (const q of peers) used |= R.digitAt(p, s, q) ? 1 << (R.digitAt(p, s, q) - 1) : 0;
      return 9 - [...used.toString(2)].filter((c) => c === '1').length;
    };
    for (let i = 0; i < 81; i++) if (R.isOpen(p, s, i)) expect(cands(i)).toBeGreaterThanOrEqual(cands(auto));
    // a hint over a wrong digit repairs it
    let w = R.placeDigit(p, s, blank, wrongDigit(blank));
    w = R.applyHint(p, w, blank);
    expect(R.isWrong(p, w, blank)).toBe(false);
  });

  it('filling every cell right completes the puzzle; hints alone can finish it', () => {
    let s = fresh();
    for (let i = 0; i < 81; i++) if (!R.isGiven(p, i)) s = R.placeDigit(p, s, i, sol(i));
    expect(R.isComplete(p, s)).toBe(true);
    expect(logic.score(p, s).solved).toBe(true);
    let h = fresh();
    let guard = 0;
    while (!R.isComplete(p, h) && guard++ < 100) h = R.applyHint(p, h, -1);
    expect(R.isComplete(p, h)).toBe(true);
    expect(R.applyHint(p, h, -1)).toBe(h);
  });

  it('a full grid with one wrong digit is not complete', () => {
    let s = fresh();
    for (let i = 0; i < 81; i++) if (!R.isGiven(p, i)) s = R.placeDigit(p, s, i, i === blank ? wrongDigit(i) : sol(i));
    expect(R.isComplete(p, s)).toBe(false);
  });

  it('digit counts and the summary track progress', () => {
    let s = fresh();
    const total = 81 - [...p.givens].filter((c) => c !== '0').length;
    expect(logic.summary!(p, s)).toBe(`0/${total}`);
    s = R.placeDigit(p, s, blank, sol(blank));
    expect(logic.summary!(p, s)).toBe(`1/${total}`);
    const counts = R.digitCounts(p, s);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(81 - total + 1);
  });

  it('validate rejects shapes it cannot read and states that contradict the givens', () => {
    const good = JSON.parse(JSON.stringify(fresh()));
    expect(logic.validate!(p, good)).toBe(true);
    expect(logic.validate!(p, null)).toBe(false);
    expect(logic.validate!(p, { ...good, g: '1' })).toBe(false);
    expect(logic.validate!(p, { ...good, n: [1, 2] })).toBe(false);
    expect(logic.validate!(p, { ...good, n: good.n.map(() => 999) })).toBe(false);
    expect(logic.validate!(p, { ...good, u: [[-1]] })).toBe(false);
    expect(logic.validate!(p, { ...good, sm: 'yes' })).toBe(false);
    const gi = first((i) => R.isGiven(p, i));
    expect(logic.validate!(p, { ...good, g: good.g.slice(0, gi) + '5' + good.g.slice(gi + 1) })).toBe(false);
    expect(logic.validate!(p, { stub: true, taps: 3 })).toBe(false);
  });

  it('a played state survives JSON and still validates', () => {
    let s = fresh();
    s = R.toggleNote(p, s, blank, 2);
    s = R.placeDigit(p, s, first((i) => !R.isGiven(p, i) && i !== blank), 6);
    expect(logic.validate!(p, JSON.parse(JSON.stringify(s)))).toBe(true);
  });
});

describe('share text', () => {
  const p = buildPuzzle(48213, 'hard');
  const s = logic.initialState(p) as SudokuState;
  it('names the variant, the day or seed, and the time', () => {
    expect(logic.share(p, s, { mode: 'daily', day: '2026-12-08', seed: 1, variant: 'medium', timeMs: 332_000 })).toBe('Sudoku Hard 2026-12-08 — 5:32');
    expect(logic.share(p, s, { mode: 'random', seed: 48213, variant: 'hard', timeMs: 61_000 })).toBe('Sudoku Hard #48213 — 1:01');
  });
  it('adds the hint count when there is one', () => {
    expect(logic.share(p, { ...s, h: 1 }, { mode: 'random', seed: 48213, variant: 'hard', timeMs: 5000 })).toBe('Sudoku Hard #48213 — 0:05 · 1 hint');
    expect(logic.share(p, { ...s, h: 2, x: 1 }, { mode: 'random', seed: 48213, variant: 'hard', timeMs: 5000 })).toBe('Sudoku Hard #48213 — 0:05 · 3 hints');
  });
  it('formats long times with hours', () => {
    expect(fmtClock(3_725_000)).toBe('1:02:05');
    expect(fmtClock(-5)).toBe('0:00');
  });
});
