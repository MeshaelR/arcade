/**
 * Pure helpers for what Spider shows while it plays: the picture between a move and the run it completes, and the
 * staggers (milliseconds before each card starts moving). No DOM, so they are unit-tested.
 *
 * The game state changes in ONE step: the move and the removal of a finished run happen together. The player must see
 * two: the cards land on the column, THEN thirteen cards fly to the foundation, THEN the card that was under them
 * turns over. `interimBoard` is the picture of the first step (the move applied, nothing removed yet).
 */
import { FLIGHT_MS } from '../../lib/cards/geometry';
import { COLS, RUN, nextRow } from '../../../../games/spider/rules';
import type { Action, Board } from '../../../../games/spider/rules';

/** Milliseconds between the ten cards of a dealt row, and between the cards of a run leaving (Ace first). */
export const DEAL_STEP = 45;
export const RUN_STEP = 40;
/** The same, for the move that wins the game: the whole closing sequence has to fit in about 3.2 s with the celebration. */
export const DEAL_STEP_WIN = 20;
export const RUN_STEP_WIN = 16;
/** Milliseconds between the cards of the opening deal: 54 cards leave the stock in well under a second. */
export const INTRO_STEP = 11;
/** How long a card takes to arrive once it starts (the engine's glide plus a little slack). */
export const ARRIVE_MS = FLIGHT_MS + 40;
/** The first step of a move that completes a run: the moved cards land and rest for this long. */
export const LAND_MS = ARRIVE_MS;

/** The board after `a` with NO finished run taken off: the picture of the first step. Never mutates `prev`. */
export function interimBoard(prev: Board, a: Action, stockCards: readonly number[]): Board {
  const cols = prev.cols.map((c) => c.slice());
  const down = prev.down.slice();
  if (a.kind === 'deal') {
    const row = nextRow(stockCards, prev.stock);
    for (let c = 0; c < COLS; c++) cols[c]!.push(row[c]!);
    return { cols, down, stock: prev.stock - 1, found: prev.found.slice() };
  }
  const src = cols[a.from]!;
  const moved = src.splice(a.idx);
  for (const code of moved) cols[a.to]!.push(code);
  // lifting the run uncovers the card under it at once (only the removal of a finished run waits)
  if (src.length > 0 && down[a.from]! >= src.length) down[a.from] = src.length - 1;
  return { cols, down, stock: prev.stock, found: prev.found.slice() };
}

/** Milliseconds the first step of a move that completes a run lasts: a deal needs all ten cards to land. */
export function landMs(a: Action, win: boolean): number {
  return (a.kind === 'deal' ? (COLS - 1) * (win ? DEAL_STEP_WIN : DEAL_STEP) : 0) + LAND_MS;
}

/** The ten cards of a row leave the stock one after another, column 0 first. */
export function dealDelays(row: readonly number[], win = false): Map<number, number> {
  const m = new Map<number, number>();
  row.forEach((code, c) => m.set(code, c * (win ? DEAL_STEP_WIN : DEAL_STEP)));
  return m;
}

/** What the second step needs: when each card of the new runs leaves, and when the last has arrived. */
export function runDelays(runs: readonly (readonly number[])[], win = false): { delays: Map<number, number>; end: number } {
  const step = win ? RUN_STEP_WIN : RUN_STEP;
  const delays = new Map<number, number>();
  let end = 0;
  runs.forEach((run, r) => {
    // a run is listed King first, Ace last: the Ace goes first and the King lands on top
    run.forEach((code, k) => {
      const d = r * (RUN - 1) * step * 0.5 + (RUN - 1 - k) * step;
      delays.set(code, d);
      end = Math.max(end, d);
    });
  });
  return { delays, end: end + ARRIVE_MS };
}

/** Cards that are face up in `after` and face down in `before`: what a finished run uncovered. */
export function uncovered(before: Board, after: Board): number[] {
  const down = new Set<number>();
  before.cols.forEach((col, c) => col.forEach((code, i) => i < before.down[c]! && down.add(code)));
  const out: number[] = [];
  after.cols.forEach((col, c) => col.forEach((code, i) => i >= after.down[c]! && down.has(code) && out.push(code)));
  return out;
}

/** The opening deal: row by row across the columns, one card every INTRO_STEP ms. */
export function introDelays(b: Board): Map<number, number> {
  const m = new Map<number, number>();
  let n = 0;
  const most = Math.max(0, ...b.cols.map((c) => c.length));
  for (let r = 0; r < most; r++) for (let c = 0; c < COLS; c++) if (r < b.cols[c]!.length) m.set(b.cols[c]![r]!, n++ * INTRO_STEP);
  return m;
}
