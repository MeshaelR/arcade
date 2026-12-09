/**
 * Spider solitaire rules: pure, deterministic, no DOM. Shared by the game logic, the solver and the UI.
 *
 * A card is one integer, its CODE: copy * 52 + suit * 13 + rank, rank 0 = Ace .. 12 = King. `copy` tells
 * apart the identical cards of a 1- or 2-suit deal, so each of the 104 cards has a stable identity the UI
 * can follow. code % 52 is the card's VALUE (suit * 13 + rank); the rules only ever look at values, so a
 * plain value (copy 0) is a valid code and every function here works on value boards and id boards alike.
 * A column lists its cards bottom to top; the first `down[c]` of them are face down, the rest face up
 * (the top card is always face up).
 */

export const COLS = 10;
export const DEALS = 5;
export const RUN = 13;
export const UNDO_CAP = 200;

/** Cards in one suit-and-rank set; code % VALUES is the card's value, code / VALUES its copy. */
export const VALUES = 52;

export const suitOf = (c: number): number => ((c % VALUES) / 13) | 0;
export const rankOf = (c: number): number => c % 13;

/**
 * `under` may sit directly beneath `over` inside one movable run: same suit, one rank higher (compared by
 * value). One modulo does it: codes stay under 8 * 52, so adding that keeps the difference positive (JS `%`
 * keeps the sign), and the only false match, value 0 over value 51, has a King as `over`.
 */
export const linked = (under: number, over: number): boolean => (under - over + 8 * VALUES) % VALUES === 1 && over % 13 !== 12;

export interface Board {
  cols: number[][];
  down: number[];
  /** Deals left in the stock (5 at the start, 10 cards each). */
  stock: number;
  /**
   * The K-to-A runs already taken off, in the order they were completed. Each is its 13 card codes in
   * column order (King first, Ace last), so the UI can fly those very cards and undo can put them back.
   */
  found: number[][];
}

export interface SpiderState extends Board {
  moves: number;
  hints: number;
  /**
   * Capped undo stack of compact entries, newest last.
   *   move: [0, from, count, to, flippedFrom, removed]
   *   deal: [1, ...removed]
   * "removed" is -1 or col * 8 + suit * 2 + flipped: a K-to-A run of that suit left that column, and
   * flipped = 1 when the face-down card under it turned over. (The run's cards themselves are not stored:
   * they are the newest entry of `found`, which undo pops.)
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

/** Cards on the table (the tableau, not the stock and not the finished runs). */
export function tableCards(b: Board): number {
  let n = 0;
  for (const c of b.cols) n += c.length;
  return n;
}

/**
 * The deal rule of genVersion 1: stock left and every column filled. The solver searches with this one, so the winnable
 * lists and the lines the solver finds are exactly what they were; `canDeal` only adds an endgame exception the solver
 * never needs.
 */
export function canDealStrict(b: Board): boolean {
  return b.stock > 0 && b.cols.every((c) => c.length > 0);
}

/**
 * A deal puts one card on every column, so the rule is that no column may be empty. The one exception: with fewer
 * cards on the table than columns (a player who has cleared everything dealt so far) no filling is possible, so the
 * deal is allowed or the game could never be finished. The deal puts a card on the empty columns too.
 */
export function canDeal(b: Board): boolean {
  return canDealStrict(b) || (b.stock > 0 && tableCards(b) < COLS);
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
  // 12 links from the Ace down to the King: same suit, ranks climbing one at a time
  for (let k = 1; k < RUN; k++) if (!linked(cards[n - 1 - k] as number, cards[n - k] as number)) return -1;
  b.found.push(cards.splice(n - RUN, RUN));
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
  const flipped = code & 1;
  const cards = b.cols[col] as number[];
  if (flipped) b.down[col] = (b.down[col] as number) + 1;
  // the same cards, in the same order, that left
  for (const c of b.found.pop() as number[]) cards.push(c);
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

/** How many times each card code occurs in play, in the undealt stock and in the runs taken off. */
export function cardCounts(b: Board, stockCards: readonly number[]): Map<number, number> {
  const counts = new Map<number, number>();
  const add = (c: number): void => void counts.set(c, (counts.get(c) ?? 0) + 1);
  for (const col of b.cols) col.forEach(add);
  for (let i = (DEALS - b.stock) * COLS; i < stockCards.length; i++) add(stockCards[i] as number);
  for (const run of b.found) run.forEach(add);
  return counts;
}

/** The same board with every card replaced by its value: what the solver searches on. Copies everything. */
export function valueBoard(b: Board): Board {
  return {
    cols: b.cols.map((c) => c.map((x) => x % VALUES)),
    down: b.down.slice(),
    stock: b.stock,
    found: b.found.map((r) => r.map((x) => x % VALUES)),
  };
}

/** The deal put back to its start, as a new game would begin; the restart itself counts as a move. */
export function restartState(puzzleCols: readonly (readonly number[])[], s: Pick<SpiderState, 'moves' | 'hints'>): SpiderState {
  return { ...initialState(puzzleCols), moves: s.moves + 1, hints: s.hints };
}

/**
 * False only when nothing can change the position: no run can legally move anywhere (moving a whole
 * face-up column to an empty one does not count, `targets` already leaves it out) and no deal is possible.
 */
export function hasAnyMove(b: Board): boolean {
  if (canDeal(b)) return true;
  for (let c = 0; c < COLS; c++) {
    const n = (b.cols[c] as number[]).length;
    for (let i = b.down[c] as number; i < n; i++) if (targets(b, c, i).length > 0) return true;
  }
  return false;
}

/** Positions `canProgress` looks at before it gives up and says it does not know. */
export const PROGRESS_CAP = 3000;

/**
 * Can the player still change anything that matters, by moves alone? Progress is a deal that becomes possible, a face-down
 * card that turns over, or a run that completes. Breadth first over `targets` moves with a visited set keyed on the
 * columns (their order is irrelevant), so the endless shuffling of a card between two cards it fits on is one position.
 *   true   some sequence of moves makes progress (or a deal is possible now)
 *   false  every position reachable by moves was seen and none makes progress: the game is lost unless the player undoes
 *   null   more than `cap` positions: unknown, to be treated as live
 * `hasAnyMove` is true in nearly every lost ending (a 7 that can sit on either of two 8s for ever); this is the test for
 * the "no useful moves" notice. Callers test isWon first. Pure, and cheap enough for a few thousand positions on a phone.
 */
export function canProgress(b: Board, cap: number = PROGRESS_CAP): boolean | null {
  if (canDeal(b)) return true;
  const keyOf = (x: Board): string =>
    x.cols
      .map((col, c) => `${x.down[c]}:${col.map((v) => v % VALUES).join(',')}`)
      .sort()
      .join('|');
  const seen = new Set<string>([keyOf(b)]);
  const queue: Board[] = [b];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head] as Board;
    for (let from = 0; from < COLS; from++) {
      const n = (cur.cols[from] as number[]).length;
      for (let idx = cur.down[from] as number; idx < n; idx++) {
        for (const to of targets(cur, from, idx)) {
          const next = forkBoard(cur, from, to);
          const e = moveInPlace(next, from, idx, to);
          if (e[4] === 1 || (e[5] as number) >= 0 || canDeal(next)) return true;
          const k = keyOf(next);
          if (seen.has(k)) continue;
          if (seen.size >= cap) return null;
          seen.add(k);
          queue.push(next);
        }
      }
    }
  }
  return false;
}

/** Windows Spider's score: 500, less a point per move, plus 100 per completed run. Display only. */
export const scoreOf = (s: Pick<SpiderState, 'moves' | 'found'>): number => 500 - s.moves + 100 * s.found.length;

export interface MoveInfo {
  /** A K-to-A run leaves the table with this action. */
  completes: boolean;
  /** Columns whose top face-down card turns over (a run leaving or a run being lifted can both do it). */
  flips: number[];
  /** For a deal: the 10 codes put down, by column. */
  dealt?: number[];
}

/** What an action will do, for animation. Derived by playing it; null when it is illegal. Pure. */
export function describeMove(stockCards: readonly number[], before: SpiderState, a: Action): MoveInfo | null {
  const after = play(stockCards, before, a);
  if (!after) return null;
  const e = after.undo[after.undo.length - 1] as number[];
  const flips: number[] = [];
  let completes = false;
  if (e[0] === 0) {
    if (e[4]) flips.push(e[1] as number);
    const rem = e[5] as number;
    if (rem >= 0) {
      completes = true;
      if (rem & 1) flips.push(rem >> 3);
    }
    return { completes, flips };
  }
  for (let i = 1; i < e.length; i++) {
    completes = true;
    if ((e[i] as number) & 1) flips.push((e[i] as number) >> 3);
  }
  return { completes, flips, dealt: nextRow(stockCards, before.stock) };
}
