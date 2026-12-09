import { describe, expect, it } from 'vitest';
import { rng } from '../core/prng';
import { dealFrom } from './deal';
import { SCAN_BUDGET, dealList } from './deals';
import { HintPlanner, findHint, signature } from './hint';
import logic from './index';
import { K, UNDO_CAP, canPlace, cardOf, initialKState, isWon, mv, options, play, rankOf, suitOf, undoLast, wellFormed } from './rules';
import type { KPuzzle, KState } from './rules';
import { solve } from './solver';

const VARIANTS = ['draw1', 'draw3'] as const;
const drawOf = (v: string) => (v === 'draw3' ? 3 : 1);

/** A state with explicit piles, for rule tests. Columns list cards bottom to top; `down` = face-down counts. */
function mk(p: Partial<KState> & { tab?: number[][] }): KState {
  const s = initialKState(dealFrom(1, 1));
  return { ...s, tab: [[], [], [], [], [], [], []], down: [0, 0, 0, 0, 0, 0, 0], found: [0, 0, 0, 0], stock: [], waste: [], ...p };
}
const C = (suit: number, rank: number) => cardOf(suit, rank);
const S = 0, H = 1, CL = 2, D = 3; // spades hearts clubs diamonds

/** Every legal primitive move from a state, as inputs for play(). */
function legal(s: KState): number[] {
  const out: number[] = [];
  if (s.stock.length) out.push(mv(K.DRAW));
  else if (s.waste.length) out.push(mv(K.RECYCLE));
  for (const o of options(s, { k: 'w' })) out.push(o.move);
  for (let c = 0; c < 7; c++) for (let i = s.down[c]!; i < s.tab[c]!.length; i++) for (const o of options(s, { k: 't', col: c, idx: i })) out.push(o.move);
  for (let su = 0; su < 4; su++) for (const o of options(s, { k: 'f', suit: su })) out.push(o.move);
  return out;
}

describe('deals and generate()', () => {
  it('the lists hold at least 3000 ascending, distinct deal seeds per variant', () => {
    for (const v of VARIANTS) {
      const list = dealList(v);
      expect(list.length).toBeGreaterThanOrEqual(3000);
      for (let i = 1; i < list.length; i++) expect(list[i]!).toBeGreaterThan(list[i - 1]!);
    }
  });

  it.each(VARIANTS)('%s: 1,000 generate() calls are deterministic and valid 52-card deals', (v) => {
    for (let i = 0; i < 1000; i++) {
      const seed = 10000 + ((i * 7919) % 90000) + i;
      const a = logic.generate(seed, v);
      expect(logic.generate(seed, v)).toEqual(a);
      expect(a.variant).toBe(v);
      expect(a.draw).toBe(drawOf(v));
      expect(dealList(v)).toContain(a.deal);
      expect(a.tab.map((c) => c.length)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(a.stock).toHaveLength(24);
      const all = [...a.tab.flat(), ...a.stock];
      expect(new Set(all).size).toBe(52);
      expect(all.every((c) => Number.isInteger(c) && c >= 0 && c < 52)).toBe(true);
      const s = logic.initialState(a);
      expect(wellFormed(a, s)).toBe(true);
      expect(logic.validate!(a, JSON.parse(JSON.stringify(s)))).toBe(true);
    }
  });

  it('variants and seeds give different deals', () => {
    expect(logic.generate(12345, 'draw1').deal).not.toBe(logic.generate(12346, 'draw1').deal);
    const spread = new Set(Array.from({ length: 200 }, (_, i) => logic.generate(20000 + i, 'draw1').deal));
    expect(spread.size).toBeGreaterThan(150);
  });

  // Pinned to genVersion 1: if these change, bump genVersion (saves and results carry it).
  it('genVersion 1 snapshot: three seeds per variant', () => {
    expect(logic.genVersion).toBe(1);
    const brief = (v: string, seed: number) => {
      const p = logic.generate(seed, v);
      return { deal: p.deal, col0: p.tab[0], col6: p.tab[6], stockTop: p.stock.slice(-3) };
    };
    expect([48213, 10000, 99999].map((s) => brief('draw1', s))).toMatchSnapshot();
    expect([48213, 10000, 99999].map((s) => brief('draw3', s))).toMatchSnapshot();
  });
});

describe('rules', () => {
  it('canPlace: alternating colours, one rank down, kings on empty columns', () => {
    const s = mk({ tab: [[C(S, 7)], [], [], [], [], [], []] });
    expect(canPlace(s.tab, C(H, 6), 0)).toBe(true);
    expect(canPlace(s.tab, C(D, 6), 0)).toBe(true);
    expect(canPlace(s.tab, C(CL, 6), 0)).toBe(false); // same colour
    expect(canPlace(s.tab, C(H, 5), 0)).toBe(false); // wrong rank
    expect(canPlace(s.tab, C(H, 13), 1)).toBe(true);
    expect(canPlace(s.tab, C(H, 12), 1)).toBe(false);
  });

  it('draw 1 and draw 3 take from the top of the stock; recycle turns the waste over', () => {
    const base = mk({ stock: [10, 11, 12, 13, 14] });
    const d1 = play(base, mv(K.DRAW), 1)!;
    expect(d1.waste).toEqual([14]);
    expect(d1.stock).toEqual([10, 11, 12, 13]);
    const d3 = play(base, mv(K.DRAW), 3)!;
    expect(d3.waste).toEqual([14, 13, 12]); // the last one drawn is on top
    const d3b = play(d3, mv(K.DRAW), 3)!;
    expect(d3b.waste).toEqual([14, 13, 12, 11, 10]); // fewer than three left: take what is there
    expect(d3b.stock).toEqual([]);
    expect(play(d3b, mv(K.DRAW), 3)).toBeNull();
    const re = play(d3b, mv(K.RECYCLE), 3)!;
    expect(re.waste).toEqual([]);
    expect(re.stock).toEqual([10, 11, 12, 13, 14]); // same draw order as the first pass
    expect(play(base, mv(K.RECYCLE), 1)).toBeNull(); // not while the stock has cards
    expect(re.moves).toBe(d3b.moves + 1);
  });

  it('moves a run, turns the next card up, and refuses illegal moves', () => {
    const s = mk({ tab: [[C(CL, 3), C(S, 8), C(H, 7), C(CL, 6)], [C(D, 9)], [C(H, 13)], [], [], [], []], down: [1, 0, 0, 0, 0, 0, 0] });
    // 8S 7H 6C onto 9D
    const m = play(s, mv(K.T2T, 0, 1, 3), 1)!;
    expect(m.tab[0]).toEqual([C(CL, 3)]);
    expect(m.down[0]).toBe(0); // the 3C turned up
    expect(m.tab[1]).toEqual([C(D, 9), C(S, 8), C(H, 7), C(CL, 6)]);
    expect(play(s, mv(K.T2T, 0, 1, 4), 1)).toBeNull(); // would include a face-down card
    expect(play(s, mv(K.T2T, 0, 2, 1), 1)).toBeNull(); // 6C on a king
    expect(play(s, mv(K.T2T, 0, 0, 1), 1)).toBeNull();
    // a king (with its run) moves to an empty column
    const k = play(m, mv(K.T2T, 2, 3, 1), 1)!;
    expect(k.tab[3]).toEqual([C(H, 13)]);
    expect(play(m, mv(K.T2T, 1, 3, 1), 1)).toBeNull(); // 6C is not a king
  });

  it('foundations build up by suit from the ace, and cards can come back down', () => {
    const s = mk({ tab: [[C(S, 2)], [C(H, 1)], [C(S, 1), C(S, 5)], [C(D, 3)], [], [], []], waste: [C(S, 1)] });
    expect(play(s, mv(K.T2F, 0), 1)).toBeNull(); // 2S needs the ace first
    const a = play(s, mv(K.W2F), 1)!;
    expect(a.found[S]).toBe(1);
    const b = play(a, mv(K.T2F, 0), 1)!;
    expect(b.found[S]).toBe(2);
    expect(b.tab[0]).toEqual([]);
    expect(play(b, mv(K.W2F), 1)).toBeNull(); // empty waste
    const back = play(b, mv(K.F2T, S, 3), 1)!; // 2S onto 3D
    expect(back.found[S]).toBe(1);
    expect(back.tab[3]).toEqual([C(D, 3), C(S, 2)]);
    expect(play(b, mv(K.F2T, S, 1), 1)).toBeNull(); // 2S on an ace
  });

  it('options() ranks foundation, then a reveal, and never offers a pointless king move', () => {
    const s = mk({
      tab: [[C(CL, 3), C(H, 6)], [C(S, 7)], [C(H, 13)], [C(D, 7)], [], [], []],
      down: [1, 0, 0, 0, 0, 0, 0],
      found: [0, 0, 0, 0],
    });
    const o = options(s, { k: 't', col: 0, idx: 1 }); // 6H onto either black... 7S yes, 7D no (same colour? D is red: 6H on red 7D no)
    expect(o.map((x) => x.dest)).toEqual([{ k: 't', col: 1 }]);
    expect(options(s, { k: 't', col: 2, idx: 0 })).toEqual([]); // king at the bottom of its column
    const t = mk({ tab: [[C(S, 1)], [], [], [], [], [], []], found: [0, 0, 0, 0] });
    expect(options(t, { k: 't', col: 0, idx: 0 })[0]!.dest).toEqual({ k: 'f' });
  });

  it('undo reverses every kind of move exactly (and counts as a move)', () => {
    for (const v of VARIANTS) {
      const r = rng(7);
      for (let g = 0; g < 20; g++) {
        let s = initialKState(dealFrom(1000 + g, drawOf(v) as 1 | 3));
        for (let i = 0; i < 120; i++) {
          const moves = legal(s);
          if (!moves.length) break;
          const m = moves[r.int(moves.length)]!;
          const n = play(s, m, drawOf(v))!;
          expect(n, `legal move refused: ${m}`).not.toBeNull();
          expect(wellFormed(dealFrom(1, 1), n)).toBe(true);
          const back = undoLast(n)!;
          expect({ ...back, moves: 0, undo: [] }).toEqual({ ...s, moves: 0, undo: [] });
          expect(back.moves).toBe(n.moves + 1);
          expect(back.undo).toEqual(s.undo);
          s = n;
        }
      }
    }
    expect(undoLast(initialKState(dealFrom(1, 1)))).toBeNull();
  });

  it('the undo list is capped and the state stays small', () => {
    const p = dealFrom(5, 1);
    let s = initialKState(p);
    // draw and recycle back and forth: always legal
    for (let i = 0; i < UNDO_CAP * 3; i++) s = play(s, s.stock.length ? mv(K.DRAW) : mv(K.RECYCLE), 1)!;
    expect(s.undo.length).toBe(UNDO_CAP);
    expect(s.moves).toBe(UNDO_CAP * 3);
    expect(JSON.stringify(s).length).toBeLessThan(10_000);
    expect(wellFormed(p, JSON.parse(JSON.stringify(s)))).toBe(true);
  });

  it('wellFormed rejects damaged saves', () => {
    const p = dealFrom(9, 1);
    const s = initialKState(p);
    expect(wellFormed(p, s)).toBe(true);
    expect(wellFormed(p, null)).toBe(false);
    expect(wellFormed(p, { ...s, tab: s.tab.slice(1) })).toBe(false);
    expect(wellFormed(p, { ...s, stock: s.stock.slice(1) })).toBe(false); // a card missing
    expect(wellFormed(p, { ...s, stock: [...s.stock.slice(1), s.tab[0]![0]!] })).toBe(false); // a card twice
    expect(wellFormed(p, { ...s, down: [1, 1, 2, 3, 4, 5, 6] })).toBe(false); // top card face down
    expect(wellFormed(p, { ...s, undo: [99999] })).toBe(false);
    expect(wellFormed(p, { ...s, moves: -1 })).toBe(false);
  });

  it('score, completion and share', () => {
    const p = logic.generate(48213, 'draw3');
    const s = initialKState(p);
    expect(logic.isComplete(p, s)).toBe(false);
    expect(logic.score(p, { ...s, moves: 12, hints: 2 })).toEqual({ solved: false, moves: 12, hints: 2 });
    const won: KState = { ...s, tab: [[], [], [], [], [], [], []], down: [0, 0, 0, 0, 0, 0, 0], found: [13, 13, 13, 13], stock: [], waste: [], moves: 99 };
    expect(isWon(won)).toBe(true);
    expect(logic.score(p, won).solved).toBe(true);
    expect(logic.share(p, won, { mode: 'daily', day: '2026-12-08', seed: 1, variant: 'draw3', timeMs: 272_000 })).toBe('4:32, 99 moves');
    expect(logic.share(p, won, { mode: 'random', seed: 48213, variant: 'draw3', timeMs: 3_725_000 })).toBe('1:02:05, 99 moves');
    expect(logic.summary!(p, won)).toBe('52/52');
  });
});

describe('solver', () => {
  it.each(VARIANTS)('%s: wins every deal in a 200-seed sample of the list, and the line replays through the rules', (v) => {
    const list = dealList(v);
    const step = Math.floor(list.length / 200);
    let checked = 0;
    for (let i = 0; i < list.length && checked < 200; i += step, checked++) {
      const p = dealFrom(list[i]!, drawOf(v) as 1 | 3);
      const r = solve(initialKState(p), p.draw, SCAN_BUDGET);
      expect(r.won, `deal ${list[i]}`).toBe(true);
      expect(r.nodes).toBeLessThanOrEqual(SCAN_BUDGET + 1);
      let s = initialKState(p);
      for (const m of r.plan) {
        s = play(s, m, p.draw)!;
        expect(s).not.toBeNull();
      }
      expect(isWon(s)).toBe(true);
      expect(s.moves).toBe(r.plan.length);
    }
    expect(checked).toBe(200);
  }, 600_000);

  it('is deterministic', () => {
    const p = dealFrom(dealList('draw1')[3]!, 1);
    const a = solve(initialKState(p), 1, SCAN_BUDGET);
    const b = solve(initialKState(p), 1, SCAN_BUDGET);
    expect(a).toEqual(b);
  });

  it('can finish from the middle of a game, and gives up within its budget on a dead one', () => {
    const p = dealFrom(dealList('draw1')[10]!, 1);
    let s = initialKState(p);
    const plan = solve(s, 1, SCAN_BUDGET).plan;
    for (const m of plan.slice(0, 40)) s = play(s, m, 1)!;
    const rest = solve(s, 1, SCAN_BUDGET);
    expect(rest.won).toBe(true);
    // two aces face up on top of kings in separate columns, nothing else: unwinnable (kings buried), tiny search
    const dead = mk({ tab: [[C(S, 13), C(S, 12)], [C(H, 12)], [], [], [], [], []], stock: [], found: [0, 0, 0, 0] });
    const r = solve(dead, 1, 1000);
    expect(r.won).toBe(false);
    expect(r.nodes).toBeLessThanOrEqual(1001);
  });

  it('hints are legal moves', () => {
    for (const v of VARIANTS) {
      const p = logic.generate(321, v);
      let s = logic.initialState(p);
      for (let i = 0; i < 12; i++) {
        const h = findHint(s, p.draw)!;
        expect(h).not.toBeNull();
        const n = play(s, h.move, p.draw);
        expect(n).not.toBeNull();
        s = n!;
      }
    }
    // no solver result (budget 0) still gives something sensible
    const p = logic.generate(55, 'draw1');
    const h = findHint(logic.initialState(p), 1, 0);
    expect(h && play(logic.initialState(p), h.move, 1)).toBeTruthy();
    expect(rankOf(cardOf(1, 5))).toBe(5);
    expect(suitOf(cardOf(1, 5))).toBe(1);
  });

  it.each(VARIANTS)('%s: following the planner\'s hints from 50 listed deals wins and never repeats a position', (v) => {
    const list = dealList(v);
    for (let n = 0; n < 50; n++) {
      const p = dealFrom(list[(n * 61) % list.length]!, drawOf(v));
      let s = initialKState(p);
      const planner = new HintPlanner();
      const seen = new Set<string>([signature(s)]);
      for (let step = 0; step < 400 && !isWon(s); step++) {
        const h = planner.hint(s, p.draw);
        expect(h, `${v} deal ${list[(n * 61) % list.length]} step ${step}`).not.toBeNull();
        s = play(s, h!.move, p.draw)!;
        expect(s).not.toBeNull();
        expect(seen.has(signature(s)), 'position repeated').toBe(false);
        seen.add(signature(s));
      }
      expect(isWon(s)).toBe(true);
    }
  });

  it('a position the solver could not win is searched once: the next Hints in it answer from the rules of thumb at once', () => {
    // dealFrom(1, 1) is a shuffle that is not on the winnable list: the solver spends its whole budget and finds nothing (~1 s)
    const s0 = initialKState(dealFrom(1, 1));
    const planner = new HintPlanner();
    const first = planner.hint(s0, 1);
    expect(first).not.toBeNull();
    const t = Date.now();
    for (let i = 0; i < 20; i++) expect(planner.hint(s0, 1)).toEqual(first);
    expect(Date.now() - t, 'twenty more Hints in the same lost position').toBeLessThan(150);
    // a bigger budget than the one that failed is still allowed to try
    expect(planner.hint(s0, 1, SCAN_BUDGET + 1)).not.toBeNull();
  }, 30_000);

  it.each(VARIANTS)('%s: the rule-of-thumb fallback (no solver) never repeats a position either', (v) => {
    const list = dealList(v);
    for (let n = 0; n < 50; n++) {
      const p = dealFrom(list[(n * 97 + 3) % list.length]!, drawOf(v));
      let s = initialKState(p);
      const seen = new Set<string>([signature(s)]);
      for (let step = 0; step < 600; step++) {
        const h = findHint(s, p.draw, 0);
        if (!h) break; // nothing useful left: the UI says so
        const next = play(s, h.move, p.draw);
        expect(next).not.toBeNull();
        s = next!;
        expect(seen.has(signature(s)), `deal ${n} step ${step}: position repeated`).toBe(false);
        seen.add(signature(s));
      }
    }
  });
});
