import { describe, expect, it } from 'vitest';
import alchemy from './index';
import { BITSET_BYTES, ELEMENTS, N, PAIRS, RECIPES, STARTERS, pairIndex } from './data';
import {
  EMPTY_TRIED,
  combine,
  decode64,
  encode64,
  exhaustedSet,
  initialState,
  isComplete,
  isState,
  mergeStates,
  movesOf,
  nextMove,
  pickHint,
} from './engine';
import type { AlchemyState } from './engine';

/** Play the whole game the way a scripted player would: always take a move that makes something new. */
function playAll(): { state: AlchemyState; moves: number } {
  let state = initialState();
  let moves = 0;
  for (;;) {
    const r = nextMove(state);
    if (!r) break;
    const res = combine(state, r.a, r.b);
    expect(res.outcome.kind).toBe('new');
    state = res.state;
    moves++;
  }
  return { state, moves };
}

describe('the element table (validator)', () => {
  const ids = ELEMENTS.map((e) => e.id);

  it('has exactly 120 elements, 4 starters, 180-220 recipes', () => {
    expect(N).toBe(120);
    expect(ids.slice(0, STARTERS)).toEqual(['earth', 'water', 'fire', 'air']);
    expect(RECIPES.length).toBeGreaterThanOrEqual(180);
    expect(RECIPES.length).toBeLessThanOrEqual(220);
    expect(new Set(ids).size).toBe(N);
  });

  it('gives every element a unique emoji and a name', () => {
    const emoji = ELEMENTS.map((e) => e.emoji.replace(/\uFE0F/g, ''));
    expect(new Set(emoji).size).toBe(N);
    for (const e of ELEMENTS) {
      expect(e.name.length).toBeGreaterThan(0);
      expect(e.emoji.length).toBeGreaterThan(0);
    }
  });

  it('gives Sugar a second, guessable recipe and no bare coloured shapes as emoji', () => {
    const sugar = ids.indexOf('sugar');
    expect(RECIPES.filter((r) => r.result === sugar).length).toBeGreaterThanOrEqual(2);
    for (const e of ELEMENTS) expect(e.emoji, e.id).not.toMatch(/^[🟠-🟫]$/u);
  });

  it('keeps every why line at 60 characters or fewer', () => {
    for (const r of RECIPES) {
      expect(r.why.length).toBeGreaterThan(0);
      expect(r.why.length).toBeLessThanOrEqual(60);
    }
  });

  it('maps no unordered pair to two results', () => {
    const seen = new Map<number, number>();
    for (const r of RECIPES) {
      const p = pairIndex(r.a, r.b);
      expect(seen.has(p), `${ids[r.a]} + ${ids[r.b]} appears twice`).toBe(false);
      seen.set(p, r.result);
    }
  });

  it('never makes a starter, and the result is never one of its own parents', () => {
    for (const r of RECIPES) {
      expect(r.result).toBeGreaterThanOrEqual(STARTERS);
      expect(r.result === r.a || r.result === r.b).toBe(false);
    }
  });

  it('reaches every element from the starters, within depth 10', () => {
    const depth = new Map<number, number>(Array.from({ length: STARTERS }, (_, i) => [i, 0] as const));
    for (let changed = true; changed; ) {
      changed = false;
      for (const r of RECIPES) {
        const da = depth.get(r.a);
        const db = depth.get(r.b);
        if (da === undefined || db === undefined) continue;
        const d = Math.max(da, db) + 1;
        if (d < (depth.get(r.result) ?? Infinity)) {
          depth.set(r.result, d);
          changed = true;
        }
      }
    }
    expect(ids.filter((_, i) => !depth.has(i))).toEqual([]);
    expect(Math.max(...depth.values())).toBeLessThanOrEqual(10);
  });

  it('gives every non-starter a recipe and at least 40% two or more', () => {
    const count = new Array<number>(N).fill(0);
    for (const r of RECIPES) count[r.result]!++;
    const non = count.slice(STARTERS);
    expect(non.every((c) => c >= 1)).toBe(true);
    expect(non.filter((c) => c >= 2).length / non.length).toBeGreaterThanOrEqual(0.4);
  });

  it('has at least 15 terminal elements (used in no recipe)', () => {
    const used = new Set<number>();
    for (const r of RECIPES) {
      used.add(r.a);
      used.add(r.b);
    }
    expect(N - used.size).toBeGreaterThanOrEqual(15);
  });

  it('fits the pair bitset in 908 bytes', () => {
    expect(PAIRS).toBe(7260);
    expect(BITSET_BYTES).toBe(908);
    expect(decode64(EMPTY_TRIED).length).toBe(908);
  });
});

describe('the scripted player', () => {
  it('discovers all 120 elements and the game is complete', () => {
    const { state, moves } = playAll();
    expect(state.found.length).toBe(120);
    expect(new Set(state.found).size).toBe(120);
    expect(moves).toBe(116);
    expect(isComplete(state)).toBe(true);
    expect(alchemy.isComplete(alchemy.generate(0, 'sandbox'), state)).toBe(true);
    expect(isState(JSON.parse(JSON.stringify(state)))).toBe(true);
    expect(nextMove(state)).toBeNull();
    expect(pickHint(state)).toBe(-1);
    expect(alchemy.summary!(alchemy.generate(0, 'sandbox'), state)).toBe('120/120');
  });

  it('brute force: every pair of found elements, tried once, still ends at 120 with a small state', () => {
    let s = initialState();
    for (let progress = true; progress; ) {
      progress = false;
      for (let i = 0; i < N; i++) {
        for (let j = i; j < N; j++) {
          if (!s.found.includes(i) || !s.found.includes(j)) continue;
          const before = s.found.length;
          s = combine(s, i, j).state;
          if (s.found.length > before) progress = true;
        }
      }
    }
    expect(s.found.length).toBe(120);
    expect(JSON.stringify(s).length).toBeLessThan(4000);
    expect(movesOf(s)).toBeGreaterThan(116);
  });
});

describe('combining', () => {
  it('earth + water makes mud once, then reports it as a repeat', () => {
    const s0 = initialState();
    const r1 = combine(s0, 0, 1);
    expect(r1.outcome.kind).toBe('new');
    expect(r1.state.found.length).toBe(5);
    expect(movesOf(r1.state)).toBe(1);
    const r2 = combine(r1.state, 1, 0); // order does not matter
    expect(r2.outcome.kind).toBe('repeat');
    expect(r2.state).toBe(r1.state);
  });

  it('remembers a failed pair and does not charge for it twice', () => {
    const s0 = initialState();
    const r1 = combine(s0, 0, 3); // earth + air is dust: pick a pair that fails instead
    expect(r1.outcome.kind).toBe('new');
    const f1 = combine(r1.state, 3, 1); // air + water: nothing
    expect(f1.outcome.kind).toBe('fail');
    expect(movesOf(f1.state)).toBe(2);
    const f2 = combine(f1.state, 1, 3);
    expect(f2.outcome.kind).toBe('again');
    expect(f2.state).toBe(f1.state);
  });

  it('allows self-pairs', () => {
    const r = combine(initialState(), 3, 3); // air + air = wind
    expect(r.outcome.kind).toBe('new');
    expect(ELEMENTS[r.state.found[4]!]!.id).toBe('wind');
  });

  it('knows a second recipe for something already found', () => {
    let s = initialState();
    s = combine(s, 1, 2).state; // steam
    s = combine(s, 0, 2).state; // lava
    const r = combine(s, 1, ELEMENTS.findIndex((e) => e.id === 'lava')); // lava + water = stone
    expect(r.outcome.kind).toBe('new');
    const again = combine(r.state, 0, 0); // earth + earth = stone, already found
    expect(again.outcome.kind).toBe('known');
    expect(again.state.found.length).toBe(r.state.found.length);
    expect(movesOf(again.state)).toBe(movesOf(r.state) + 1);
  });

  it('never mutates the state it was given', () => {
    const s0 = initialState();
    const copy = JSON.parse(JSON.stringify(s0));
    combine(s0, 0, 1);
    expect(s0).toEqual(copy);
  });
});

describe('dimming and hints', () => {
  const idx = (id: string) => ELEMENTS.findIndex((e) => e.id === id);

  it('starts with only dead ends dim, and dims an element once all its results are found', () => {
    const s0 = initialState();
    expect(exhaustedSet(s0).size).toBe(0); // all four starters still have something to make
    // a terminal is exhausted as soon as it is found
    const all = { ...s0, found: ELEMENTS.map((e) => e.index), at: ELEMENTS.map(() => 0) };
    expect(exhaustedSet(all).size).toBe(N);
    const without = { ...all, found: all.found.filter((i) => i !== idx('lava')), at: all.at.slice(1) };
    const dim = exhaustedSet(without);
    expect(dim.has(idx('earth'))).toBe(false); // earth still makes lava
    expect(dim.has(idx('volcano'))).toBe(true); // volcano makes nothing new
  });

  it('a hint names a found element that can still make something new, and cycles', () => {
    let s = initialState();
    const h0 = pickHint(s);
    expect(h0).toBeGreaterThanOrEqual(0);
    expect(s.found).toContain(h0);
    const seen = new Set<number>();
    for (let k = 0; k < 8; k++) seen.add(pickHint({ ...s, hints: k }));
    expect(seen.size).toBeGreaterThan(1);
    // at every step of the scripted game the hinted element really has a new combination
    for (;;) {
      const m = nextMove(s);
      if (!m) break;
      const h = pickHint(s);
      const found = new Set(s.found);
      expect(RECIPES.some((r) => (r.a === h || r.b === h) && !found.has(r.result) && found.has(r.a) && found.has(r.b))).toBe(true);
      expect(exhaustedSet(s).has(h)).toBe(false);
      s = combine(s, m.a, m.b).state;
    }
  });
});

describe('validate and merge', () => {
  const puzzle = alchemy.generate(0, 'sandbox');
  const mud = combine(initialState(), 0, 1).state;
  const wind = combine(initialState(), 3, 3).state;

  it('validate accepts good states and rejects damaged ones', () => {
    expect(alchemy.validate!(puzzle, initialState())).toBe(true);
    expect(alchemy.validate!(puzzle, mud)).toBe(true);
    for (const bad of [
      null,
      42,
      {},
      { ...mud, tried: 'abc' },
      { ...mud, found: [0, 1, 2] },
      { ...mud, found: [0, 1, 2, 3, 3], at: [0, 0, 0, 0, 0] },
      { ...mud, found: [0, 1, 2, 3, 999], at: [0, 0, 0, 0, 0] },
      { ...mud, at: [0] },
      { ...mud, hints: -1 },
      { ...mud, hints: 1.5 },
      { found: mud.found, at: mud.at },
    ]) {
      expect(alchemy.validate!(puzzle, bad)).toBe(false);
    }
  });

  it('merge keeps both devices progress: union of found, union of tried, max of hints', () => {
    const a = { ...mud, hints: 2 };
    const b = { ...wind, hints: 5 };
    const m = mergeStates(a, b);
    expect(m.found.slice().sort((x, y) => x - y)).toEqual([0, 1, 2, 3, ELEMENTS.findIndex((e) => e.id === 'mud'), ELEMENTS.findIndex((e) => e.id === 'wind')].sort((x, y) => x - y));
    expect(m.found.length).toBe(6);
    expect(m.hints).toBe(5);
    expect(movesOf(m)).toBe(2);
    expect(alchemy.validate!(puzzle, m)).toBe(true);
    // the pair each device tried is remembered
    expect(combine(m, 0, 1).outcome.kind).toBe('repeat');
    expect(combine(m, 3, 3).outcome.kind).toBe('repeat');
  });

  it('merge is commutative, associative and idempotent', () => {
    const c = combine(mud, 1, 2).state;
    const d = combine(wind, 0, 2).state;
    const states = [initialState(), mud, wind, c, d, playAll().state];
    for (const x of states) {
      expect(mergeStates(x, x)).toEqual(x);
      for (const y of states) {
        expect(mergeStates(x, y)).toEqual(mergeStates(y, x));
        for (const z of states) expect(mergeStates(mergeStates(x, y), z)).toEqual(mergeStates(x, mergeStates(y, z)));
      }
    }
  });

  it('merging with the finished game gives the finished game', () => {
    const full = playAll().state;
    const m = mergeStates(mud, full);
    expect(m.found.length).toBe(120);
    expect(isComplete(m)).toBe(true);
  });
});

describe('base64', () => {
  it('round-trips arbitrary bytes of every length', () => {
    for (let len = 0; len < 12; len++) {
      const b = Uint8Array.from({ length: len }, (_, i) => (i * 37 + 11) & 255);
      expect(Array.from(decode64(encode64(b)))).toEqual(Array.from(b));
    }
    expect(encode64(Uint8Array.from([77, 97, 110]))).toBe('TWFu');
  });
});

describe('generate / state', () => {
  it('is deterministic, and the same for every seed (a sandbox has one puzzle)', () => {
    const base = alchemy.generate(0, 'sandbox');
    for (let seed = 0; seed < 1000; seed++) {
      const p = alchemy.generate(seed, 'sandbox');
      expect(p).toEqual(base);
      expect(JSON.stringify(p)).toBe(JSON.stringify(base));
      const s = alchemy.initialState(p);
      expect(alchemy.validate!(p, s)).toBe(true);
      expect(alchemy.isComplete(p, s)).toBe(false);
      expect(alchemy.score(p, s)).toEqual({ solved: false, moves: 0, hints: 0 });
      expect(JSON.stringify(s).length).toBeLessThan(1500);
    }
  });

  it('is pinned to genVersion 1 (bump genVersion if this snapshot has to change)', () => {
    expect(alchemy.genVersion).toBe(1);
    for (const seed of [0, 48213, 99999]) {
      expect(alchemy.generate(seed, 'sandbox')).toMatchInlineSnapshot(`
        {
          "digest": 1395192384,
          "recipes": 217,
          "total": 120,
        }
      `);
    }
    expect(alchemy.initialState(alchemy.generate(0, 'sandbox'))).toEqual({
      found: [0, 1, 2, 3],
      at: [0, 0, 0, 0],
      tried: EMPTY_TRIED,
      hints: 0,
    });
    expect(EMPTY_TRIED.length).toBe(1212);
  });

  it('shares a short text with the count', () => {
    const p = alchemy.generate(0, 'sandbox');
    const t = alchemy.share(p, mud0(), { mode: 'sandbox', seed: 0, variant: 'sandbox', timeMs: 0 });
    expect(t).toContain('5/120');
  });
});

function mud0(): AlchemyState {
  return combine(initialState(), 0, 1).state;
}
