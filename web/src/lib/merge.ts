import type { SavePayload } from './types';

const ts = (iso: string): number => Date.parse(iso);

/** How a game with `merge` combines two copies of a save (see GameLogic.merge). */
export type StateMerger = (a: unknown, b: unknown) => { state: unknown; summary?: string };
/** Pure: both sides changed a save whose game can merge. */
export function mergePayloads(a: SavePayload, b: SavePayload, merge: StateMerger, nowMs = Date.now()): SavePayload {
  const m = merge(a.state, b.state);
  const newer = ts(b.updatedAt) > ts(a.updatedAt) ? b : a;
  const out: SavePayload = {
    ...newer,
    state: m.state,
    elapsedMs: Math.max(a.elapsedMs, b.elapsedMs),
    done: a.done || b.done,
    // strictly newer than both inputs, so every device converges on the merged row
    updatedAt: new Date(Math.max(nowMs, ts(a.updatedAt) + 1, ts(b.updatedAt) + 1)).toISOString(),
  };
  if (m.summary !== undefined) out.summary = m.summary;
  return out;
}
