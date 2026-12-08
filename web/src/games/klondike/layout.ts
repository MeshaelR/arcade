/** Pure layout maths for the Klondike table: where every card sits for a given board size. No DOM. */
import { COLS, SUITS, rankOf } from '../../../../games/klondike/rules';
import type { KState } from '../../../../games/klondike/rules';

export interface Geo {
  cw: number;
  ch: number;
  gap: number;
  x0: number;
  topY: number;
  tabY: number;
  /** Bottom edge of the area the tableau may use. */
  bottom: number;
  fd: number;
  fu: number;
  fdMin: number;
  fuMin: number;
}

export type Zone = 'stock' | 'waste' | 'tab' | 'found';

export interface Pos {
  x: number;
  y: number;
  z: number;
  up: boolean;
  zone: Zone;
  col: number;
  idx: number;
}

const ROW_GAP = 10;

export function geometry(boardW: number, boardH: number): Geo {
  const pad = 6;
  const gap = Math.max(3, Math.min(8, Math.round(boardW * 0.011)));
  let cw = Math.floor((boardW - 2 * pad - 6 * gap) / 7);
  cw = Math.max(20, Math.min(cw, 84));
  // The tallest realistic column (6 face down, 13 face up) must still fit when fully compressed.
  const fdMin = 5;
  const fuMin = 14;
  for (; cw > 24; cw--) {
    const ch = Math.round(cw * 1.4);
    if (6 + ch + ROW_GAP + ch + 6 * fdMin + 12 * fuMin + 4 <= boardH) break;
  }
  const ch = Math.round(cw * 1.4);
  const gridW = 7 * cw + 6 * gap;
  const fd = Math.max(fdMin, Math.round(ch * 0.19));
  const fu = Math.max(fuMin, Math.round(ch * 0.36));
  // A tall screen has room the worst column never uses: push the table down by that much, so the stock, waste
  // and foundations sit in thumb reach and nothing compresses earlier than it would at the top.
  const slack = boardH - (6 + 2 * ch + ROW_GAP + 6 * fd + 12 * fu + 4);
  const topY = 6 + Math.max(0, Math.floor(slack));
  const tabY = topY + ch + ROW_GAP;
  return { cw, ch, gap, x0: Math.round((boardW - gridW) / 2), topY, tabY, bottom: boardH - 4, fd, fu, fdMin, fuMin };
}

export const colX = (g: Geo, c: number): number => g.x0 + c * (g.cw + g.gap);

/** Vertical step between face-down and face-up cards of a column, compressed so the column fits. */
export function steps(g: Geo, nDown: number, nUp: number): { fd: number; fu: number } {
  const span = g.bottom - g.tabY - g.ch;
  let fu = g.fu;
  let fd = g.fd;
  if (nUp > 1 && nDown * fd + (nUp - 1) * fu > span) fu = Math.max(g.fuMin, Math.min(fu, (span - nDown * fd) / (nUp - 1)));
  if (nDown * fd + Math.max(0, nUp - 1) * fu > span && nDown > 0) fd = Math.max(g.fdMin, Math.min(fd, (span - Math.max(0, nUp - 1) * fu) / nDown));
  return { fd, fu };
}

/** Position of all 52 cards (indexed by card code). */
export function layoutCards(s: KState, draw: number, g: Geo): Pos[] {
  const out: Pos[] = new Array(52);
  for (let c = 0; c < COLS; c++) {
    const col = s.tab[c]!;
    const nd = s.down[c]!;
    const { fd, fu } = steps(g, nd, col.length - nd);
    const x = colX(g, c);
    let y = g.tabY;
    for (let i = 0; i < col.length; i++) {
      out[col[i]!] = { x, y, z: 10 + i, up: i >= nd, zone: 'tab', col: c, idx: i };
      y += i < nd ? fd : fu;
    }
  }
  for (let su = 0; su < SUITS; su++) {
    for (let r = 1; r <= s.found[su]!; r++) out[su * 13 + r - 1] = { x: colX(g, 3 + su), y: g.topY, z: 10 + r, up: true, zone: 'found', col: su, idx: r - 1 };
  }
  s.stock.forEach((card, i) => {
    out[card] = { x: colX(g, 0), y: g.topY, z: 10 + i, up: false, zone: 'stock', col: 0, idx: i };
  });
  const n = s.waste.length;
  const fan = draw === 3 ? Math.round(g.cw * 0.45) : 0;
  s.waste.forEach((card, i) => {
    const k = Math.max(0, i - (n - 3)); // 0,1,2 for the last three
    out[card] = { x: colX(g, 1) + (fan && i >= n - 3 ? k * fan : 0), y: g.topY, z: 10 + i, up: true, zone: 'waste', col: 1, idx: i };
  });
  return out;
}

export const RANK_LABEL = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUIT_GLYPH = ['♠︎', '♥︎', '♣︎', '♦︎'];
export const SUIT_NAME = ['spades', 'hearts', 'clubs', 'diamonds'];
const RANK_NAME = ['', 'Ace', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King'];
export const cardName = (code: number): string => `${RANK_NAME[rankOf(code)]} of ${SUIT_NAME[Math.floor(code / 13)]}`;
