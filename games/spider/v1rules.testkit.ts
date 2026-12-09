// TEST KIT ONLY (nothing imports this in the app). The genVersion 1 rules, value-only, kept verbatim so migrate.test.ts can play
// the rules that wrote old saves: found = suits, no identities. Do not edit.
/**
 * Spider solitaire rules: pure, deterministic, no DOM. Shared by the game logic, the solver and the UI.
 *
 * A card is one integer: suit * 13 + rank, rank 0 = Ace .. 12 = King. A column lists its cards bottom
 * to top; the first `down[c]` of them are face down, the rest face up (the top card is always face up).
 */

export const COLS = 10;
export const DEALS = 5;
export const RUN = 13;
export const UNDO_CAP = 200;

export const suitOf = (c: number): number => (c / 13) | 0;
export const rankOf = (c: number): number => c % 13;

/** `under` may sit directly beneath `over` inside one movable run: same suit, one rank higher. */
export const linked = (under: number, over: number): boolean => under === over + 1 && over % 13 !== 12;

export interface Board {
  cols: number[][];
  down: number[];
  /** Deals left in the stock (5 at the start, 10 cards each). */
  stock: number;
  /** Suits of the K-to-A runs already taken off, in the order they were completed. */
  found: number[];
}

export interface SpiderState extends Board {
  moves: number;
  hints: number;
  /**
   * Capped undo stack of compact entries, newest last.
   *   move: [0, from, count, to, flippedFrom, removed]
   *   deal: [1, ...removed]
   * "removed" is -1 or col * 8 + suit * 2 + flipped: a K-to-A run of that suit left that column, and
   * flipped = 1 when the face-down card under it turned over.
   */
  undo: number[][];
}

export type Action = { kind: 'move'; from: number; idx: number; to: number } | { kind: 'deal' };

export function emptyBoard(): Board {
  return { cols: Array.from({ length: COLS }, () => []), down: new Array<number>(COLS).fill(0), stock: DEALS, found: [] };
}

export function cloneBoard(b: Board): Board {
  return { cols: b.cols.map((c) => c.slice()), down: b.down.slice(), stock: b.stock, found: b.found.slice() };
}

/** Copy only what a move on columns `a` and `b` touches; every other column array is shared (read-only). */
export function forkBoard(b: Board, a: number, c: number): Board {
  const cols = b.cols.slice();
  cols[a] = (cols[a] as number[]).slice();
  if (c !== a) cols[c] = (cols[c] as number[]).slice();
  return { cols, down: b.down.slice(), stock: b.stock, found: b.found.slice() };
}

/** Length of the same-suit descending run ending at the top of the column (face-up cards only). */
export function topRunLen(cards: readonly number[], down: number): number {
  const n = cards.length;
  if (n === 0) return 0;
  let i = n - 1;
  while (i > down && linked(cards[i - 1] as number, cards[i] as number)) i--;
  return n - i;
}

/** True when cards[idx..] is face up and forms one same-suit descending run. */
export function isMovable(cards: readonly number[], down: number, idx: number): boolean {
  const n = cards.length;
  if (idx < down || idx >= n) return false;
  for (let i = idx; i < n - 1; i++) if (!linked(cards[i] as number, cards[i + 1] as number)) return false;
  return true;
}

/**
 * Columns the run starting at (from, idx) may legally go to, in column order, with at most ONE empty
 * column (all empty columns are equivalent). Moving a whole all-face-up column to an empty one is
 * pointless and is not offered.
 */
export function targets(b: Board, from: number, idx: number): number[] {
  const src = b.cols[from] as number[];
  if (!isMovable(src, b.down[from] as number, idx)) return [];
  const x = src[idx] as number;
  const want = rankOf(x) + 1;
  const out: number[] = [];
  let empty = -1;
  for (let t = 0; t < COLS; t++) {
    if (t === from) continue;
    const col = b.cols[t] as number[];
    if (col.length === 0) {
      if (empty < 0 && idx > 0) empty = t;
    } else if (rankOf(col[col.length - 1] as number) === want) out.push(t);
  }
  if (empty >= 0) out.push(empty);
  return out;
}

export function canMove(b: Board, from: number, idx: number, to: number): boolean {
  if (from === to || to < 0 || to >= COLS || from < 0 || from >= COLS) return false;
  const src = b.cols[from] as number[];
  if (!isMovable(src, b.down[from] as number, idx)) return false;
  const dst = b.cols[to] as number[];
  if (dst.length === 0) return true;
  return rankOf(dst[dst.length - 1] as number) === rankOf(src[idx] as number) + 1;
}

export function canDeal(b: Board): boolean {
  return b.stock > 0 && b.cols.every((c) => c.length > 0);
}

/** The order a tap tries destinations in: same-suit builds, then the longest resulting run, empty columns last. */
export function rankTargets(b: Board, from: number, idx: number, list: number[] = targets(b, from, idx)): number[] {
  const src = b.cols[from] as number[];
  const x = src[idx] as number;
  const n = src.length - idx;
  const key = (t: number): number => {
    const col = b.cols[t] as number[];
    if (col.length === 0) return -1;
    const top = col[col.length - 1] as number;
    if (suitOf(top) === suitOf(x)) return 1000 + n + topRunLen(col, b.down[t] as number);
    return n;
  };
  return list
    .map((t) => [t, key(t)] as const)
    .sort((p, q) => q[1] - p[1] || p[0] - q[0])
    .map((p) => p[0]);
}

/** Code for "column `col` lost a K-to-A run of `suit`; `flipped` = a face-down card under it turned over". */
const removeCode = (col: number, suit: number, flipped: number): number => col * 8 + suit * 2 + flipped;

/** Take a finished K-to-A run off the top of `col` if there is one. Returns its remove code or -1. */
function removeRun(b: Board, col: number): number {
  const cards = b.cols[col] as number[];
  const n = cards.length;
  if (n < RUN || n - RUN < (b.down[col] as number)) return -1;
  const ace = cards[n - 1] as number;
  if (rankOf(ace) !== 0) return -1;
  for (let k = 1; k < RUN; k++) if (cards[n - 1 - k] !== ace + k) return -1;
  cards.length = n - RUN;
  b.found.push(suitOf(ace));
  let flipped = 0;
  if (cards.length > 0 && (b.down[col] as number) >= cards.length) {
    b.down[col] = cards.length - 1;
    flipped = 1;
  }
  return removeCode(col, suitOf(ace), flipped);
}

/** Result of an in-place move: what the undo entry needs. The caller owns copy-on-write of the two columns. */
export function moveInPlace(b: Board, from: number, idx: number, to: number): number[] {
  const src = b.cols[from] as number[];
  const dst = b.cols[to] as number[];
  const count = src.length - idx;
  for (let i = idx; i < src.length; i++) dst.push(src[i] as number);
  src.length = idx;
  let flipped = 0;
  if (src.length > 0 && (b.down[from] as number) >= src.length) {
    b.down[from] = src.length - 1;
    flipped = 1;
  }
  const rem = removeRun(b, to);
  return [0, from, count, to, flipped, rem];
}

/** `row` = the 10 stock cards being dealt, one per column. Mutates every column: clone first. */
export function dealInPlace(b: Board, row: readonly number[]): number[] {
  for (let c = 0; c < COLS; c++) (b.cols[c] as number[]).push(row[c] as number);
  b.stock--;
  const entry = [1];
  for (let c = 0; c < COLS; c++) {
    const r = removeRun(b, c);
    if (r >= 0) entry.push(r);
  }
  return entry;
}

/** Reverse one undo entry in place (columns must already be private copies). */
export function undoInPlace(b: Board, entry: readonly number[]): void {
  if (entry[0] === 0) {
    const [, from, count, to, flipped, rem] = entry as [number, number, number, number, number, number];
    if (rem >= 0) reinstate(b, rem);
    const dst = b.cols[to] as number[];
    const src = b.cols[from] as number[];
    const moved = dst.splice(dst.length - count, count);
    for (const c of moved) src.push(c);
    if (flipped) b.down[from] = (b.down[from] as number) + 1;
  } else {
    for (let i = entry.length - 1; i >= 1; i--) reinstate(b, entry[i] as number);
    for (let c = 0; c < COLS; c++) (b.cols[c] as number[]).pop();
    b.stock++;
  }
}

function reinstate(b: Board, code: number): void {
  const col = (code / 8) | 0;
  const suit = (code % 8) >> 1;
  const flipped = code & 1;
  const cards = b.cols[col] as number[];
  if (flipped) b.down[col] = (b.down[col] as number) + 1;
  for (let k = RUN - 1; k >= 0; k--) cards.push(suit * 13 + k);
  b.found.pop();
}

/** The columns an undo entry touches (for copy-on-write). */
function touched(entry: readonly number[]): number[] {
  if (entry[0] === 0) {
    const out = [entry[1] as number, entry[3] as number];
    return out;
  }
  return [];
}

export function initialState(cols: readonly (readonly number[])[]): SpiderState {
  return {
    cols: cols.map((c) => c.slice()),
    down: cols.map((c) => Math.max(0, c.length - 1)),
    stock: DEALS,
    found: [],
    moves: 0,
    hints: 0,
    undo: [],
  };
}

function pushUndo(undo: number[][], entry: number[]): number[][] {
  const next = undo.length >= UNDO_CAP ? undo.slice(undo.length - UNDO_CAP + 1) : undo.slice();
  next.push(entry);
  return next;
}

/** The 10 cards the next deal puts down. */
export function nextRow(stockCards: readonly number[], stockLeft: number): number[] {
  const at = (DEALS - stockLeft) * COLS;
  return stockCards.slice(at, at + COLS);
}

/** Play an action; null when it is illegal. Never mutates `s`. */
export function play(stockCards: readonly number[], s: SpiderState, a: Action): SpiderState | null {
  if (a.kind === 'deal') {
    if (!canDeal(s)) return null;
    const b = cloneBoard(s);
    const entry = dealInPlace(b, nextRow(stockCards, s.stock));
    return { ...b, moves: s.moves + 1, hints: s.hints, undo: pushUndo(s.undo, entry) };
  }
  if (!canMove(s, a.from, a.idx, a.to)) return null;
  const b = forkBoard(s, a.from, a.to);
  const entry = moveInPlace(b, a.from, a.idx, a.to);
  return { ...b, moves: s.moves + 1, hints: s.hints, undo: pushUndo(s.undo, entry) };
}

/** Undo the last action. Counts as a move. Null when there is nothing to undo. */
export function undoLast(s: SpiderState): SpiderState | null {
  const entry = s.undo[s.undo.length - 1];
  if (!entry) return null;
  const idxs = touched(entry);
  const b = idxs.length ? forkBoard(s, idxs[0] as number, idxs[1] as number) : cloneBoard(s);
  undoInPlace(b, entry);
  // a move's removed run is re-added to column `to`, which forkBoard already copied
  return { ...b, moves: s.moves + 1, hints: s.hints, undo: s.undo.slice(0, -1) };
}

export function isWon(s: Board): boolean {
  return s.found.length === 8;
}

/** All cards still in play plus the runs taken off: must always equal the dealt deck. */
export function cardCounts(b: Board, stockCards: readonly number[]): number[] {
  const counts = new Array<number>(52).fill(0);
  for (const col of b.cols) for (const c of col) counts[c] = (counts[c] as number) + 1;
  for (let i = (DEALS - b.stock) * COLS; i < stockCards.length; i++) counts[stockCards[i] as number]!++;
  for (const s of b.found) for (let k = 0; k < RUN; k++) counts[s * 13 + k]!++;
  return counts;
}
