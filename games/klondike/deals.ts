import { DEAL_LISTS } from './deal-lists';

/** Node budget the scan tool used: the solver wins every listed deal within it. */
export const SCAN_BUDGET = 40000;

const cache = new Map<string, number[]>();

/**
 * The verified-winnable deal seeds for a variant ('draw1' | 'draw3'), ascending. Stored delta-encoded in
 * deal-lists.ts: the first entry is the seed itself, each next one the step from the one before.
 */
export function dealList(variant: string): number[] {
  let list = cache.get(variant);
  if (!list) {
    const src = DEAL_LISTS[variant];
    if (!src) throw new Error(`no deal list for ${variant}`);
    list = [];
    let acc = 0;
    for (const d of src.deltas) list.push((acc += d));
    cache.set(variant, list);
  }
  return list;
}
