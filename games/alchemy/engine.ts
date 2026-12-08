/** Alchemy rules: pure functions over the saved state. No DOM, no Date, no randomness. */
import { BITSET_BYTES, ELEMENTS, N, PAIRS, RECIPE_OF, RECIPES_WITH, STARTERS, pairIndex } from './data';
import type { Recipe } from './data';

export interface AlchemyState {
  /** Element indexes in discovery order (ties broken by index). The four starters come first. */
  found: number[];
  /** Parallel to `found`: how many pairs had been tried when the element was found (the "recent" clock). */
  at: number[];
  /** Tried pairs: a 908-byte bitset (one bit per unordered pair, self-pairs included), base64. */
  tried: string;
  /** Hints asked for. */
  hints: number;
}

// ---- base64, with no dependency on btoa/atob so this stays DOM-free ----
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

export function encode64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63]! : '=';
    out += i + 2 < bytes.length ? B64[n & 63]! : '=';
  }
  return out;
}

export function decode64(text: string): Uint8Array {
  const clean = text.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 6) / 8));
  let acc = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < clean.length; i++) {
    acc = (acc << 6) | B64.indexOf(clean[i]!);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      if (o < out.length) out[o++] = (acc >> bits) & 255;
    }
  }
  return out;
}

export const EMPTY_TRIED: string = encode64(new Uint8Array(BITSET_BYTES));
export const TRIED_LENGTH = EMPTY_TRIED.length;

export const hasBit = (bits: Uint8Array, i: number): boolean => ((bits[i >> 3]! >> (i & 7)) & 1) === 1;
const setBit = (bits: Uint8Array, i: number): void => {
  bits[i >> 3] = bits[i >> 3]! | (1 << (i & 7));
};
export function popcount(bits: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < bits.length; i++) {
    let v = bits[i]!;
    while (v) {
      n += v & 1;
      v >>= 1;
    }
  }
  return n;
}

export function initialState(): AlchemyState {
  const found = Array.from({ length: STARTERS }, (_, i) => i);
  return { found, at: found.map(() => 0), tried: EMPTY_TRIED, hints: 0 };
}

export const triedBits = (s: AlchemyState): Uint8Array => decode64(s.tried);
export const movesOf = (s: AlchemyState): number => popcount(triedBits(s));
export const foundSet = (s: AlchemyState): Set<number> => new Set(s.found);
export const isComplete = (s: AlchemyState): boolean => s.found.length >= N;

export type Outcome =
  /** A new element. */
  | { kind: 'new'; recipe: Recipe }
  /** The pair works, but the element was already found. */
  | { kind: 'known'; recipe: Recipe }
  /** Nothing happens, first time. */
  | { kind: 'fail' }
  /** This pair was tried before and made nothing. */
  | { kind: 'again' }
  /** This pair was tried before and made an element already found. */
  | { kind: 'repeat'; recipe: Recipe };

/** Combine two elements. Returns the next state (the same object when nothing changed) and what happened. */
export function combine(state: AlchemyState, a: number, b: number): { state: AlchemyState; outcome: Outcome } {
  const p = pairIndex(a, b);
  const bits = triedBits(state);
  const recipe = RECIPE_OF.get(p);
  if (hasBit(bits, p)) {
    return { state, outcome: recipe ? { kind: 'repeat', recipe } : { kind: 'again' } };
  }
  setBit(bits, p);
  const tried = encode64(bits);
  if (!recipe) return { state: { ...state, tried }, outcome: { kind: 'fail' } };
  if (state.found.includes(recipe.result)) return { state: { ...state, tried }, outcome: { kind: 'known', recipe } };
  return {
    state: { ...state, tried, found: [...state.found, recipe.result], at: [...state.at, popcount(bits)] },
    outcome: { kind: 'new', recipe },
  };
}

/** Found elements with nothing new left to make: every recipe they take part in gives something already found. */
export function exhaustedSet(state: AlchemyState): Set<number> {
  const found = foundSet(state);
  const out = new Set<number>();
  for (const i of found) {
    if (RECIPES_WITH[i]!.every((r) => found.has(r.result))) out.add(i);
  }
  return out;
}

/**
 * The element a hint points at: a found element that can still make something new with another found one.
 * Deterministic: the candidates in index order, rotated by how many hints were already used.
 * -1 when there is nothing left to find.
 */
export function pickHint(state: AlchemyState): number {
  const found = foundSet(state);
  const cands: number[] = [];
  for (const i of [...found].sort((x, y) => x - y)) {
    if (RECIPES_WITH[i]!.some((r) => !found.has(r.result) && found.has(r.a) && found.has(r.b))) cands.push(i);
  }
  return cands.length ? cands[state.hints % cands.length]! : -1;
}

/** A pair that makes a new element right now, or null: the scripted player and the e2e test use it. */
export function nextMove(state: AlchemyState): Recipe | null {
  const found = foundSet(state);
  for (const i of [...found].sort((x, y) => x - y)) {
    for (const r of RECIPES_WITH[i]!) if (!found.has(r.result) && found.has(r.a) && found.has(r.b)) return r;
  }
  return null;
}

/** Read from a save, so untrusted: true only for something the code above can use. */
export function isState(x: unknown): x is AlchemyState {
  if (!x || typeof x !== 'object') return false;
  const s = x as Record<string, unknown>;
  const { found, at, tried, hints } = s;
  if (!Array.isArray(found) || !Array.isArray(at) || found.length !== at.length || found.length > N) return false;
  const seen = new Set<number>();
  for (const f of found) {
    if (!Number.isInteger(f) || (f as number) < 0 || (f as number) >= N || seen.has(f as number)) return false;
    seen.add(f as number);
  }
  for (let i = 0; i < STARTERS; i++) if (!seen.has(i)) return false;
  if (!at.every((v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= PAIRS)) return false;
  if (typeof tried !== 'string' || tried.length !== TRIED_LENGTH || !B64_RE.test(tried)) return false;
  return Number.isInteger(hints) && (hints as number) >= 0;
}

/** Set union of discoveries and tried pairs, max of hints. Commutative, associative, idempotent. */
export function mergeStates(a: AlchemyState, b: AlchemyState): AlchemyState {
  const at = new Map<number, number>();
  for (const s of [a, b]) {
    s.found.forEach((f, i) => {
      const t = s.at[i]!;
      const cur = at.get(f);
      at.set(f, cur === undefined ? t : Math.min(cur, t));
    });
  }
  const order = [...at.keys()].sort((x, y) => at.get(x)! - at.get(y)! || x - y);
  const x = triedBits(a);
  const y = triedBits(b);
  for (let i = 0; i < x.length; i++) x[i] = x[i]! | (y[i] ?? 0);
  return { found: order, at: order.map((f) => at.get(f)!), tried: encode64(x), hints: Math.max(a.hints, b.hints) };
}

export const nameOf = (i: number): string => ELEMENTS[i]!.name;
