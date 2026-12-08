import raw from './alchemy.json' with { type: 'json' };
import { hashSeed } from '../core/prng';

/** One element of the set. `index` is its position in alchemy.json and is what saves store. */
export interface Element {
  index: number;
  id: string;
  name: string;
  emoji: string;
}

export interface Recipe {
  a: number;
  b: number;
  result: number;
  why: string;
}

type Raw = { elements: [string, string, string][]; recipes: [string, string, string, string][] };
const data = raw as Raw;

export const ELEMENTS: readonly Element[] = data.elements.map(([id, name, emoji], index) => ({ index, id, name, emoji }));
export const N = ELEMENTS.length;
/** The four elements every game starts with: the first four entries of alchemy.json. */
export const STARTERS = 4;
export const BY_ID: ReadonlyMap<string, number> = new Map(ELEMENTS.map((e) => [e.id, e.index]));

const idx = (id: string): number => {
  const i = BY_ID.get(id);
  if (i === undefined) throw new Error(`alchemy.json: unknown element "${id}"`);
  return i;
};

/** Unordered pair -> bit position: triangular numbering, 0 .. N*(N+1)/2 - 1 (7260 for 120 elements). */
export function pairIndex(i: number, j: number): number {
  const lo = i < j ? i : j;
  const hi = i < j ? j : i;
  return (hi * (hi + 1)) / 2 + lo;
}
export const PAIRS = (N * (N + 1)) / 2;
export const BITSET_BYTES = Math.ceil(PAIRS / 8);

export const RECIPES: readonly Recipe[] = data.recipes.map(([a, b, r, why]) => ({ a: idx(a), b: idx(b), result: idx(r), why }));

/** pair bit -> the recipe that makes something from it. */
export const RECIPE_OF: ReadonlyMap<number, Recipe> = new Map(RECIPES.map((r) => [pairIndex(r.a, r.b), r]));

/** For every element, the recipes it takes part in. */
export const RECIPES_WITH: readonly (readonly Recipe[])[] = (() => {
  const out: Recipe[][] = ELEMENTS.map(() => []);
  for (const r of RECIPES) {
    out[r.a]!.push(r);
    if (r.b !== r.a) out[r.b]!.push(r);
  }
  return out;
})();

/** Short fingerprint of the whole table: pinned by a snapshot, so a data edit cannot slip past genVersion. */
export const DIGEST: number = hashSeed(JSON.stringify(data));
