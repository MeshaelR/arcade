import { describe, expect, it } from 'vitest';
import { dealFrom } from '../../../../games/klondike/deal';
import { initialKState } from '../../../../games/klondike/rules';
import type { KState } from '../../../../games/klondike/rules';
import { colX, geometry, layoutCards } from './layout';

// Board sizes (px) the game area gets: header, random bar, status line and button bar already taken off.
const BOARDS: [string, number, number][] = [
  ['360x640', 360, 450],
  ['390x844', 390, 650],
  ['430x932', 430, 740],
  ['desktop 520x800', 520, 640],
];

/** The worst realistic column: 6 face down and a king-to-ace run of 13 face up. */
function tall(): KState {
  const s = initialKState(dealFrom(1, 1));
  const col0 = Array.from({ length: 19 }, (_, i) => i);
  return { ...s, tab: [col0, [], [], [], [], [], []], down: [6, 0, 0, 0, 0, 0, 0], stock: [], waste: [] };
}

describe('layout', () => {
  it.each(BOARDS)('%s: seven columns fit the width and the tallest column fits the height', (_n, w, h) => {
    const g = geometry(w, h);
    expect(colX(g, 6) + g.cw).toBeLessThanOrEqual(w);
    expect(g.x0).toBeGreaterThanOrEqual(0);
    const pos = layoutCards(tall(), 1, g);
    const last = pos[18]!;
    expect(last.y + g.ch).toBeLessThanOrEqual(g.bottom + 0.5);
    // every face-up card keeps a readable strip
    for (let i = 7; i < 18; i++) expect(pos[i + 1]!.y - pos[i]!.y).toBeGreaterThanOrEqual(g.fuMin - 0.01);
    // and a fresh deal does not compress at all
    const fresh = layoutCards(initialKState(dealFrom(7, 1)), 1, g);
    const c6 = fresh.filter((p) => p.zone === 'tab' && p.col === 6).sort((a, b) => a.idx - b.idx);
    expect(c6[1]!.y - c6[0]!.y).toBeCloseTo(g.fd, 5);
  });

  it('a tall board pushes the table down by the height the worst column does not need; a short one stays at the top', () => {
    const tallBoard = geometry(390, 650);
    expect(tallBoard.topY).toBeGreaterThan(60);
    // the worst column, uncompressed, still ends exactly inside the board
    expect(tallBoard.tabY + tallBoard.ch + 6 * tallBoard.fd + 12 * tallBoard.fu).toBeLessThanOrEqual(tallBoard.bottom);
    const pos = layoutCards(tall(), 1, tallBoard);
    expect(pos[18]!.y - pos[0]!.y).toBeCloseTo(6 * tallBoard.fd + 12 * tallBoard.fu, 5);
    expect(geometry(360, 450).topY).toBe(6);
  });

  it('the waste fans in draw 3 and stacks in draw 1', () => {
    const g = geometry(390, 650);
    const s = { ...initialKState(dealFrom(3, 3)), waste: [1, 2, 3, 4], stock: [] };
    const p3 = layoutCards(s, 3, g);
    expect(p3[4]!.x).toBeGreaterThan(p3[3]!.x);
    expect(p3[3]!.x).toBeGreaterThan(p3[2]!.x);
    expect(p3[2]!.x).toBe(p3[1]!.x); // only the last three fan out
    const p1 = layoutCards(s, 1, g);
    expect(new Set([1, 2, 3, 4].map((c) => p1[c]!.x)).size).toBe(1);
  });
});
