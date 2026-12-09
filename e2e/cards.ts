/**
 * Helpers shared by the card-table specs (klondike.spec.ts, cards-desktop.spec.ts, cards-landscape.spec.ts, and the
 * Spider cases that join them). Everything here talks to the engine's test hooks only: card-<id> (data-pile, data-idx,
 * data-up, data-card), slot-<key>, and the table's own testid.
 */
import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { SCAN_BUDGET } from '../games/klondike/deals';
import logic from '../games/klondike/index';
import { K, mvA, mvB, mvKind, mvN, options, sourceCard, suitOf } from '../games/klondike/rules';
import type { Dest, KState, Source } from '../games/klondike/rules';
import { solve } from '../games/klondike/solver';
import { GEN_VERSION, spiderDeal } from './spiderdeal';
import type { SpiderState } from '../games/spider/rules';

// Deal 353 of the Draw 1 list has one of the shortest known solutions (118 moves).
export const SEED = 10160;
export const solutionFor = (variant: string, seed: number) => {
  const p = logic.generate(seed, variant);
  return { p, plan: solve(logic.initialState(p), p.draw, SCAN_BUDGET).plan };
};

export function sourceOfMove(s: KState, m: number): Source {
  switch (mvKind(m)) {
    case K.W2T:
    case K.W2F:
      return { k: 'w' };
    case K.T2F:
      return { k: 't', col: mvA(m), idx: s.tab[mvA(m)]!.length - 1 };
    case K.T2T:
      return { k: 't', col: mvA(m), idx: s.tab[mvA(m)]!.length - mvN(m) };
    default:
      throw new Error(`unexpected move ${m}`);
  }
}
export function destOfMove(m: number): Dest {
  return mvKind(m) === K.W2F || mvKind(m) === K.T2F ? { k: 'f' } : { k: 't', col: mvB(m) };
}
export const sameDest = (a: Dest, b: Dest) => a.k === b.k && (a.k === 'f' || a.col === (b as { col: number }).col);

/** A tableau-to-tableau move that is legal on the dealt table of this seed (one exists in most deals). */
export function firstColumnMove(s: KState): { src: Source & { k: 't' }; code: number; to: number } | null {
  for (let c = 0; c < 7; c++) {
    const col = s.tab[c]!;
    if (col.length === 0) continue;
    const src = { k: 't' as const, col: c, idx: col.length - 1 };
    const o = options(s, src).find((x) => x.dest.k === 't');
    if (o && o.dest.k === 't') return { src, code: sourceCard(s, src), to: o.dest.col };
  }
  return null;
}
/** Find a seed whose dealt table has such a move. */
export function seedWithColumnMove(variant = 'draw1'): { seed: number; state: KState; move: NonNullable<ReturnType<typeof firstColumnMove>> } {
  for (let seed = SEED; seed < SEED + 200; seed++) {
    const state = logic.initialState(logic.generate(seed, variant));
    const move = firstColumnMove(state);
    if (move) return { seed, state, move };
  }
  throw new Error('no deal with a column move');
}

export const TOP_LEFT = { position: { x: 8, y: 8 } }; // the strip of a card that is never covered

/**
 * Wait until a card has nothing left to animate: its glide and flip, delay included. (A card in a staggered draw sits
 * still on the stock during its delay, which Playwright's own "stable" check takes for rest.)
 */
export async function arrived(loc: Locator) {
  await expect
    .poll(() => loc.evaluate((e) => e.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).length), { timeout: 5000 })
    .toBe(0);
}

export async function tapCard(page: Page, code: number) {
  const card = page.getByTestId(`card-${code}`);
  await arrived(card);
  await card.tap(TOP_LEFT);
}

/** Tap (touch) or click (mouse) the middle of the stock place: the pile's top card, or the empty place, takes it. */
export async function drawStock(page: Page, how: 'tap' | 'click' = 'tap') {
  const b = (await page.getByTestId('slot-stock').boundingBox())!;
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  if (how === 'tap') await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** A box that has stopped moving (cards glide for 200 ms after every move). */
export async function settled(loc: Locator) {
  await arrived(loc);
  let prev = await loc.boundingBox();
  for (let i = 0; i < 25; i++) {
    await loc.page().waitForTimeout(70);
    const now = await loc.boundingBox();
    if (prev && now && prev.x === now.x && prev.y === now.y) return now;
    prev = now;
  }
  throw new Error('card never settled');
}

/**
 * A real pointer drag: press `grab` px inside the card's top-left corner, several moves, release with the card's centre
 * on (cx, cy). `hold` waits with the button down before the first move.
 */
export async function dragTo(page: Page, code: number, cx: number, cy: number, opts: { hold?: number; grab?: number } = {}) {
  const grab = opts.grab ?? 8;
  const box = await settled(page.getByTestId(`card-${code}`));
  const sx = box.x + grab;
  const sy = box.y + grab;
  const ex = cx - (box.width / 2 - grab);
  const ey = cy - (box.height / 2 - grab);
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  if (opts.hold) await page.waitForTimeout(opts.hold);
  await page.mouse.move(sx + (ex - sx) / 3, sy + (ey - sy) / 3, { steps: 4 });
  await page.mouse.move(ex, ey, { steps: 8 });
  await page.mouse.up();
}

export async function centreOf(loc: Locator) {
  const b = await settled(loc);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** Drag a Klondike card onto a destination: the foundation of its suit, or the top card (or empty place) of a column. */
export async function dragCard(page: Page, s: KState, src: Source, dest: Dest) {
  const code = sourceCard(s, src);
  let target: { x: number; y: number };
  if (dest.k === 'f') target = await centreOf(page.getByTestId(`slot-f${suitOf(code)}`));
  else {
    const col = s.tab[dest.col]!;
    target = await centreOf(col.length ? page.getByTestId(`card-${col[col.length - 1]}`) : page.getByTestId(`slot-t${dest.col}`));
  }
  await dragTo(page, code, target.x, target.y);
}

/** Where every card is and whether it is face up: enough to tell that a reload restored the same table. */
export const tableSnapshot = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-id]')).map((e) => {
      const r = e.getBoundingClientRect();
      return `${e.getAttribute('data-id')}:${Math.round(r.x)},${Math.round(r.y)}${e.getAttribute('data-up') === '1' ? 'u' : 'd'}`;
    }),
  );

export const pileOf = (page: Page, code: number) => page.getByTestId(`card-${code}`).getAttribute('data-pile');

/** Put a saved Klondike state on the server for the signed-in profile, so the next page.goto opens it. */
export async function putKlondikeSave(page: Page, player: string, variant: string, seed: number, state: KState, elapsedMs = 5000) {
  const key = `klondike:random:${variant}:${seed}`;
  const put = await page.request.put(`/api/progress/${encodeURIComponent(key)}`, {
    data: { player, updatedAt: new Date().toISOString(), payload: { state, elapsedMs, done: false, genVersion: logic.genVersion, variant, seed } },
  });
  expect(put.status()).toBe(200);
  return key;
}

/** Put a saved Spider state on the server for the signed-in profile, so the next page.goto opens it. */
export async function putSpiderSave(page: Page, player: string, variant: string, seed: number, state: SpiderState, elapsedMs = 5000) {
  const key = `spider:random:${variant}:${seed}`;
  const put = await page.request.put(`/api/progress/${encodeURIComponent(key)}`, {
    data: { player, updatedAt: new Date().toISOString(), payload: { state, elapsedMs, done: false, genVersion: GEN_VERSION, variant, seed } },
  });
  expect(put.status()).toBe(200);
  return key;
}

/** The puzzle a Spider seed and variant deal (the same one the page shows). */
export const spiderPuzzle = (variant: string, seed: number) => spiderDeal(seed, variant);

/** Every animation of the page has ended (a move's glide, a run's flight, a flip). */
export async function quiet(page: Page) {
  await page.waitForFunction(() => document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).length === 0, undefined, { timeout: 8000 });
}
