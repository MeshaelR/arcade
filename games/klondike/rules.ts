/**
 * Klondike rules engine: pure, deterministic, no DOM. Shared by the game logic, the solver and the UI.
 *
 * Cards are ints 0..51: code = suit * 13 + (rank - 1). Suits: 0 spades, 1 hearts, 2 clubs, 3 diamonds
 * (odd suits are red). Rank 1 is the ace, 13 the king.
 *
 * Moves are small ints (see `mv`), so the undo stack in the saved state stays tiny.
 */

export const SUITS = 4;
export const COLS = 7;
export const UNDO_CAP = 400;

export const rankOf = (c: number): number => (c % 13) + 1;
export const suitOf = (c: number): number => Math.floor(c / 13);
export const isRed = (c: number): boolean => (suitOf(c) & 1) === 1;
export const cardOf = (suit: number, rank: number): number => suit * 13 + rank - 1;

/** Move kinds. */
export const K = { DRAW: 0, RECYCLE: 1, W2T: 2, W2F: 3, T2F: 4, T2T: 5, F2T: 6 } as const;
export type Kind = (typeof K)[keyof typeof K];

/**
 * Pack a move. Layout: kind(3 bits) | a(3) | b(3) | n(4) | flip(1).
 *   DRAW n=cards drawn · RECYCLE · W2T b=column · W2F a=suit · T2F a=column b=suit
 *   T2T a=from b=to n=cards · F2T a=suit b=column.   flip = the move turned a face-down card up.
 * Callers build moves without `flip` (and without the derived a/b of W2F/T2F); `play` fills them in.
 */
export const mv = (kind: Kind, a = 0, b = 0, n = 0, flip = 0): number => kind | (a << 3) | (b << 6) | (n << 9) | (flip << 13);
export const mvKind = (m: number): Kind => (m & 7) as Kind;
export const mvA = (m: number): number => (m >> 3) & 7;
export const mvB = (m: number): number => (m >> 6) & 7;
export const mvN = (m: number): number => (m >> 9) & 15;
export const mvFlip = (m: number): number => (m >> 13) & 1;

export interface KPuzzle {
  seed: number;
  variant: string;
  /** Cards turned over per draw: 1 or 3. */
  draw: 1 | 3;
  /** No undo and no hints. */
  strict?: boolean;
  /** The listed winnable deal this puzzle was dealt from. */
  deal: number;
  /** The seven columns as dealt, bottom to top; the last card of each is face up. */
  tab: number[][];
  /** The stock as dealt; the top (next to draw) is the LAST element. */
  stock: number[];
}

export interface KState {
  /** Columns, bottom to top. The first `down[c]` cards of column c are face down. */
  tab: number[][];
  down: number[];
  /** Cards on each suit's foundation: the top card is cardOf(suit, found[suit]). */
  found: number[];
  /** Next card to draw is the LAST element. */
  stock: number[];
  /** Top (playable) card is the LAST element. */
  waste: number[];
  /** Moves made, undo included. */
  moves: number;
  hints: number;
  /** Capped list of packed moves, newest last. */
  undo: number[];
}

export function initialKState(p: KPuzzle): KState {
  return {
    tab: p.tab.map((c) => c.slice()),
    down: [0, 1, 2, 3, 4, 5, 6],
    found: [0, 0, 0, 0],
    stock: p.stock.slice(),
    waste: [],
    moves: 0,
    hints: 0,
    undo: [],
  };
}

export const cloneState = (s: KState): KState => ({
  tab: s.tab.map((c) => c.slice()),
  down: s.down.slice(),
  found: s.found.slice(),
  stock: s.stock.slice(),
  waste: s.waste.slice(),
  moves: s.moves,
  hints: s.hints,
  undo: s.undo.slice(),
});

export const foundTotal = (s: { found: number[] }): number => s.found[0]! + s.found[1]! + s.found[2]! + s.found[3]!;
export const isWon = (s: KState): boolean => foundTotal(s) === 52;
export const allFaceUp = (s: KState): boolean => s.down.every((d) => d === 0);

/** Can `card` be put on column `col` (a face-up card of the opposite colour one rank higher, or a king on an empty column)? */
export function canPlace(tab: readonly (readonly number[])[], card: number, col: number): boolean {
  const c = tab[col]!;
  if (c.length === 0) return rankOf(card) === 13;
  const top = c[c.length - 1]!;
  return rankOf(top) === rankOf(card) + 1 && isRed(top) !== isRed(card);
}

/** After cards leave column `c`: turn its new top card up when it was face down. Returns 1 when it did. */
function reveal(s: KState, c: number): number {
  const col = s.tab[c]!;
  if (col.length > 0 && s.down[c] === col.length) {
    s.down[c]!--;
    return 1;
  }
  return 0;
}

/**
 * Apply one move. Returns the next state (a new object; moves + 1, undo extended) or null when the move is illegal.
 * `draw` is cards per draw (1 or 3) and only matters for DRAW.
 */
export function play(s: KState, m: number, draw: number): KState | null {
  const kind = mvKind(m);
  const n0 = cloneNoUndo(s);
  const st = n0;
  let rec = 0;
  switch (kind) {
    case K.DRAW: {
      const n = Math.min(draw, st.stock.length);
      if (n === 0) return null;
      for (let i = 0; i < n; i++) st.waste.push(st.stock.pop()!);
      rec = mv(K.DRAW, 0, 0, n);
      break;
    }
    case K.RECYCLE: {
      if (st.stock.length > 0 || st.waste.length === 0) return null;
      st.stock = st.waste.reverse();
      st.waste = [];
      rec = mv(K.RECYCLE);
      break;
    }
    case K.W2T: {
      const b = mvB(m);
      const card = st.waste[st.waste.length - 1];
      if (card === undefined || b >= COLS || !canPlace(st.tab, card, b)) return null;
      st.waste.pop();
      st.tab[b]!.push(card);
      rec = mv(K.W2T, 0, b);
      break;
    }
    case K.W2F: {
      const card = st.waste[st.waste.length - 1];
      if (card === undefined || st.found[suitOf(card)] !== rankOf(card) - 1) return null;
      st.waste.pop();
      st.found[suitOf(card)]!++;
      rec = mv(K.W2F, suitOf(card));
      break;
    }
    case K.T2F: {
      const a = mvA(m);
      const col = st.tab[a];
      if (!col || col.length === 0 || st.down[a] === col.length) return null;
      const card = col[col.length - 1]!;
      if (st.found[suitOf(card)] !== rankOf(card) - 1) return null;
      col.pop();
      st.found[suitOf(card)]!++;
      rec = mv(K.T2F, a, suitOf(card), 0, reveal(st, a));
      break;
    }
    case K.T2T: {
      const a = mvA(m);
      const b = mvB(m);
      const n = mvN(m);
      if (a === b || a >= COLS || b >= COLS || n < 1) return null;
      const from = st.tab[a]!;
      if (n > from.length - st.down[a]!) return null;
      const card = from[from.length - n]!;
      if (!canPlace(st.tab, card, b)) return null;
      const moved = from.splice(from.length - n, n);
      for (const c of moved) st.tab[b]!.push(c);
      rec = mv(K.T2T, a, b, n, reveal(st, a));
      break;
    }
    case K.F2T: {
      const a = mvA(m);
      const b = mvB(m);
      if (a >= SUITS || b >= COLS || st.found[a]! === 0) return null;
      const card = cardOf(a, st.found[a]!);
      if (!canPlace(st.tab, card, b)) return null;
      st.found[a]!--;
      st.tab[b]!.push(card);
      rec = mv(K.F2T, a, b);
      break;
    }
    default:
      return null;
  }
  st.moves = s.moves + 1;
  st.hints = s.hints;
  const undo = s.undo.length >= UNDO_CAP ? s.undo.slice(s.undo.length - UNDO_CAP + 1) : s.undo.slice();
  undo.push(rec);
  st.undo = undo;
  return st;
}

function cloneNoUndo(s: KState): KState {
  return { tab: s.tab.map((c) => c.slice()), down: s.down.slice(), found: s.found.slice(), stock: s.stock.slice(), waste: s.waste.slice(), moves: s.moves, hints: s.hints, undo: [] };
}

/** Take back the last move. Counts as a move (score.moves). Null when there is nothing to undo. */
export function undoLast(s: KState): KState | null {
  if (s.undo.length === 0) return null;
  const st = cloneNoUndo(s);
  const m = s.undo[s.undo.length - 1]!;
  const a = mvA(m);
  const b = mvB(m);
  const n = mvN(m);
  switch (mvKind(m)) {
    case K.DRAW:
      for (let i = 0; i < n; i++) st.stock.push(st.waste.pop()!);
      break;
    case K.RECYCLE:
      st.waste = st.stock.reverse();
      st.stock = [];
      break;
    case K.W2T:
      st.waste.push(st.tab[b]!.pop()!);
      break;
    case K.W2F:
      st.found[a]!--;
      st.waste.push(cardOf(a, st.found[a]! + 1));
      break;
    case K.T2F:
      st.found[b]!--;
      st.tab[a]!.push(cardOf(b, st.found[b]! + 1));
      if (mvFlip(m)) st.down[a]!++;
      break;
    case K.T2T: {
      const to = st.tab[b]!;
      const moved = to.splice(to.length - n, n);
      for (const c of moved) st.tab[a]!.push(c);
      if (mvFlip(m)) st.down[a]!++;
      break;
    }
    case K.F2T:
      st.tab[b]!.pop();
      st.found[a]!++;
      break;
  }
  st.undo = s.undo.slice(0, -1);
  st.moves = s.moves + 1;
  return st;
}

/** Where a tap or a drag starts. */
export type Source = { k: 'w' } | { k: 't'; col: number; idx: number } | { k: 'f'; suit: number };

/** The card at the bottom of the moving run, or -1. */
export function sourceCard(s: KState, src: Source): number {
  if (src.k === 'w') return s.waste.length ? s.waste[s.waste.length - 1]! : -1;
  if (src.k === 'f') return s.found[src.suit]! > 0 ? cardOf(src.suit, s.found[src.suit]!) : -1;
  const col = s.tab[src.col];
  if (!col || src.idx < s.down[src.col]! || src.idx >= col.length) return -1;
  return col[src.idx]!;
}

/** A tap or drag destination: the foundation, or a tableau column. */
export type Dest = { k: 'f' } | { k: 't'; col: number };

export interface Option {
  dest: Dest;
  /** The packed move that performs it (feed to `play`). */
  move: number;
  score: number;
}

/**
 * Every legal destination for the run starting at `src`, best first: foundation, then a move that turns a
 * face-down card up, then one that empties a column, then the rest; moves onto an empty column come last.
 * A king that already sits at the bottom of its column never gets offered another empty column.
 */
export function options(s: KState, src: Source): Option[] {
  const card = sourceCard(s, src);
  if (card < 0) return [];
  const out: Option[] = [];
  let run = 1;
  let fromCol = -1;
  if (src.k === 't') {
    fromCol = src.col;
    run = s.tab[src.col]!.length - src.idx;
  }
  // foundation: single cards only, never from the foundation itself
  if (src.k !== 'f' && run === 1 && s.found[suitOf(card)] === rankOf(card) - 1) {
    out.push({ dest: { k: 'f' }, move: src.k === 'w' ? mv(K.W2F) : mv(K.T2F, src.col), score: 100 });
  }
  let sawEmpty = false;
  for (let j = 0; j < COLS; j++) {
    if (j === fromCol || !canPlace(s.tab, card, j)) continue;
    const empty = s.tab[j]!.length === 0;
    if (empty) {
      if (sawEmpty) continue; // empty columns are interchangeable
      sawEmpty = true;
      if (src.k === 't' && src.idx === 0) continue; // a king already at the bottom
    }
    let score = 20;
    if (src.k === 't') {
      if (src.idx === s.down[src.col]! && src.idx > 0) score = 60 + s.down[src.col]!; // turns a card up
      else if (src.idx === 0) score = 40; // empties the column
    } else if (src.k === 'f') score = 10;
    if (empty) score -= 15;
    const move = src.k === 'w' ? mv(K.W2T, 0, j) : src.k === 'f' ? mv(K.F2T, src.suit, j) : mv(K.T2T, src.col, j, run);
    out.push({ dest: { k: 't', col: j }, move, score });
  }
  return out.sort((x, y) => y.score - x.score);
}

/** Cards on the stock and waste together, as the cyclic draw order D (see solver) and the waste size p. */
export const drawOrder = (s: KState): number[] => s.waste.concat(s.stock.slice().reverse());

/** A structurally sound state: 52 distinct cards, every pile consistent. Used to reject a corrupt save. */
export function wellFormed(p: KPuzzle, x: unknown): x is KState {
  if (typeof x !== 'object' || x === null) return false;
  const s = x as Partial<KState>;
  const ints = (a: unknown, len?: number): a is number[] => Array.isArray(a) && (len === undefined || a.length === len) && a.every((v) => Number.isInteger(v));
  if (!Array.isArray(s.tab) || s.tab.length !== COLS || !s.tab.every((c) => ints(c))) return false;
  if (!ints(s.down, COLS) || !ints(s.found, SUITS) || !ints(s.stock) || !ints(s.waste) || !ints(s.undo) || !s.undo.every((m) => m >= 0 && m < 16384 && (m & 7) <= 6)) return false;
  if (!Number.isInteger(s.moves) || s.moves! < 0 || !Number.isInteger(s.hints) || s.hints! < 0 || s.undo.length > UNDO_CAP) return false;
  const seen = new Uint8Array(52);
  const take = (c: number): boolean => {
    if (c < 0 || c > 51 || seen[c]) return false;
    seen[c] = 1;
    return true;
  };
  for (let c = 0; c < COLS; c++) {
    const col = s.tab[c]!;
    const d = s.down[c]!;
    if (d < 0 || d > col.length || (col.length > 0 && d === col.length)) return false;
    for (const v of col) if (!take(v)) return false;
  }
  for (let su = 0; su < SUITS; su++) {
    const f = s.found[su]!;
    if (f < 0 || f > 13) return false;
    for (let r = 1; r <= f; r++) if (!take(cardOf(su, r))) return false;
  }
  for (const v of s.stock) if (!take(v)) return false;
  for (const v of s.waste) if (!take(v)) return false;
  if (!(p.draw === 1 || p.draw === 3)) return false;
  return seen.every((v) => v === 1);
}
