import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import { dailySeed } from '../games/core/daily.ts';
import { rng } from '../games/core/prng';
import { deck } from '../games/spider/deal';
import type { Suits } from '../games/spider/deal';
import { solveDeal } from '../games/spider/solver.ts';
import * as v1 from '../games/spider/v1rules.testkit';
import { drawStock, quiet, spiderPuzzle } from './cards';
import { createProfile, saveOnServer, today, uniqueName } from './helpers';

/**
 * Spider saves of genVersion 1 (value-only cards, found = suits) through the REAL shell: open, migrate, same position; a
 * finished daily stays finished (no fresh deal, no celebration, written back at once). The old rules are the test kit's.
 */
test.use({ hasTouch: true });

const CASES: [string, number][] = [
  ['s1', 48213],
  ['s2', 77123],
  ['s4', 31007],
];
const suitsOf = (v: string): Suits => (v === 's1' ? 1 : v === 's2' ? 2 : 4);

/** The deal as the OLD game dealt it: values only. */
function v1Deal(deal: number, suits: Suits) {
  const cards = rng(deal).shuffle(deck(suits).map((x) => x % 52));
  const cols: number[][] = [];
  let at = 0;
  for (let c = 0; c < v1.COLS; c++) {
    const n = c < 4 ? 6 : 5;
    cols.push(cards.slice(at, at + n));
    at += n;
  }
  return { cols, stock: cards.slice(at, at + v1.DEALS * v1.COLS) };
}

/** A genVersion 1 position partway through the solver's line: at least one run already taken off and a deal made. */
function midGame(variant: string, seed: number) {
  const p = spiderPuzzle(variant, seed);
  const old = v1Deal(p.deal, suitsOf(variant));
  const line = solveDeal(p.cols, p.stock, suitsOf(variant))!;
  expect(line).not.toBeNull();
  let o = v1.initialState(old.cols);
  let i = 0;
  let extra = 0;
  while (i < line.actions.length - 1 && (o.found.length < 1 || o.stock === v1.DEALS || extra < 4)) {
    o = v1.play(old.stock, o, line.actions[i] as v1.Action)!;
    i++;
    if (o.found.length >= 1 && o.stock < v1.DEALS) extra++;
  }
  return { p, old, o, line: line.actions, i };
}

/** Every card is where the old state puts it, by VALUE (rank and suit), face up or down as it says. */
async function expectByValue(page: Page, o: v1.SpiderState) {
  const got = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-id]')).map((e) => ({ pile: e.getAttribute('data-pile')!, idx: Number(e.getAttribute('data-idx')), up: e.getAttribute('data-up') === '1', card: e.getAttribute('data-card') })),
  );
  const at = new Map(got.map((c) => [`${c.pile}:${c.idx}`, c]));
  o.cols.forEach((col, c) =>
    col.forEach((v, k) => {
      const c0 = at.get(`t${c}:${k}`);
      expect(c0, `column ${c} card ${k} exists`).toBeDefined();
      expect(c0!.up, `column ${c} card ${k} face ${k >= o.down[c]! ? 'up' : 'down'}`).toBe(k >= o.down[c]!);
      if (c0!.up) expect(c0!.card, `column ${c} card ${k}`).toBe(`${v % 13}-${Math.floor(v / 13)}`);
    }),
  );
  expect(got.filter((c) => c.pile[0] === 't').length).toBe(o.cols.reduce((n, c) => n + c.length, 0));
  expect(got.filter((c) => c.pile[0] === 's').length).toBe(o.stock * v1.COLS);
  o.found.forEach((suit, n) => {
    for (let k = 0; k < v1.RUN; k++) expect(at.get(`f${n}:${k}`)?.card, `finished run ${n}, card ${k}`).toBe(`${k}-${suit}`);
  });
  expect(got.filter((c) => c.pile[0] === 'f').length).toBe(o.found.length * v1.RUN);
  expect(got.length).toBe(104);
}

const rowOf = async (page: Page, id: string, key: string) => (await saveOnServer(page, id, key)) as { done: boolean; state: { moves: number }; elapsedMs: number; solved?: boolean; genVersion: number } | undefined;

async function putOld(page: Page, id: string, key: string, state: unknown, variant: string, seed: number, extra: Record<string, unknown> = {}) {
  const r = await page.request.put(`/api/progress/${encodeURIComponent(key)}`, {
    data: { player: id, updatedAt: new Date().toISOString(), payload: { state, elapsedMs: 9000, done: false, genVersion: 1, variant, seed, ...extra } },
  });
  expect(r.status()).toBe(200);
}

for (const [V, SEED] of CASES) test(`a genVersion 1 Spider save (${V}) opens as the same position, keeps its clock, makes no toast, and play carries on`, async ({ page }) => {
  test.setTimeout(90_000);
  const id = await createProfile(page, uniqueName('Sm'));
  const { old, o, line, i } = midGame(V, SEED);
  expect(o.found.length).toBeGreaterThanOrEqual(1);
  expect(o.stock).toBeLessThan(v1.DEALS);
  const key = `spider:random:${V}:${SEED}`;
  await putOld(page, id, key, o, V, SEED);
  await page.goto(`/play/spider?seed=${SEED}&v=${V}`);
  await expect(page.getByTestId('sp-board')).toBeVisible();
  await expect(page.getByTestId('sp-moves')).toHaveText(String(o.moves));
  await expect(page.getByTestId('sp-deals')).toHaveText(`${o.stock} ${o.stock === 1 ? 'deal' : 'deals'} left`);
  // opened at rest: no deal-in of a table that was already played
  await quiet(page);
  await expectByValue(page, o);
  await expect(page.getByTestId('shell-timer')).toHaveText(/^0:(09|1\d)/);
  await expect(page.locator('.toast')).toHaveCount(0);
  // looking writes nothing: the row is still the old one
  await page.waitForTimeout(2500);
  expect((await rowOf(page, id, key))!.genVersion).toBe(1);
  // a reload shows the same table (the row on the server is still the old one: it is migrated again, identically)
  await page.reload();
  await expect(page.getByTestId('sp-moves')).toHaveText(String(o.moves));
  await quiet(page);
  await expectByValue(page, o);

  // the next move of the solver's line: a deal or a column move, played through the UI
  const a = line[i]!;
  let next: v1.SpiderState;
  if (a.kind === 'deal') {
    await drawStock(page);
    next = v1.play(old.stock, o, a as v1.Action)!;
  } else {
    const card = page.locator(`[data-pile="t${a.from}"][data-idx="${a.idx}"]`);
    const topOfDest = page.locator(`[data-pile="t${a.to}"]`).last();
    const box = (await card.boundingBox())!;
    const dest = (await ((o.cols[a.to]!.length ? topOfDest : page.getByTestId(`slot-t${a.to}`)).boundingBox()))!;
    await page.mouse.move(box.x + 8, box.y + 8);
    await page.mouse.down();
    await page.mouse.move(box.x + 8 + (dest.x - box.x) / 2, box.y + 8 + (dest.y - box.y) / 2, { steps: 5 });
    await page.mouse.move(dest.x + dest.width / 2, dest.y + dest.height / 2, { steps: 8 });
    await page.mouse.up();
    next = v1.play(old.stock, o, a as v1.Action)!;
  }
  await expect(page.getByTestId('sp-moves')).toHaveText(String(next.moves));
  await quiet(page);
  await expectByValue(page, next);
  // and now the migrated state is written under the current genVersion
  await expect.poll(async () => (await rowOf(page, id, key))?.genVersion, { timeout: 10_000 }).toBe(2);
  await page.getByTestId('sp-undo').click();
  await expect(page.getByTestId('sp-moves')).toHaveText(String(next.moves + 1)); // undo counts as a move
  await quiet(page);
  await expectByValue(page, o); // Undo works on the migrated save: the position before the move is back
});

test('a finished genVersion 1 daily stays finished: every run in its place, no fresh deal, no celebration, written back at once, tile and time kept', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Sf'));
  const seed = dailySeed('spider', today());
  const variant = 's2';
  const key = `spider:daily:${today()}`;
  const won: v1.SpiderState = { cols: Array.from({ length: v1.COLS }, () => []), down: new Array<number>(v1.COLS).fill(0), stock: 0, found: [0, 0, 0, 0, 1, 1, 1, 1], moves: 141, hints: 2, undo: [] };
  await putOld(page, id, key, won, variant, seed, { done: true, solved: true, elapsedMs: 83_000 });
  // Home reads it as finished
  await page.goto('/');
  await expect(page.getByTestId('status-spider')).toHaveText('✓ 1:23');
  await page.goto('/play/spider');
  await expect(page.getByTestId('sp-board')).toBeVisible();
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  await expect(page.getByTestId('done-time')).toHaveText('1:23');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('result-bar')).toContainText('Solved');
  // the finished table: 104 cards on eight finished runs, nothing dealt, nothing falling
  await expect(page.getByTestId('sp-deals')).toHaveText('0 deals left');
  await expect(page.getByTestId('sp-moves')).toHaveText('141');
  const piles = async () => page.evaluate(() => Array.from(document.querySelectorAll('[data-id]')).map((e) => e.getAttribute('data-pile')![0]));
  for (let n = 0; n < 8; n++) {
    await page.waitForTimeout(250);
    expect(await page.locator('.table.celebrating').count(), 'no celebration of a game that was only opened').toBe(0);
  }
  const p = await piles();
  expect(p.length).toBe(104);
  expect(p.every((x) => x === 'f')).toBe(true);
  // it is written back under the current genVersion at once, with the same time and result
  await expect.poll(async () => (await rowOf(page, id, key))?.genVersion, { timeout: 10_000 }).toBe(2);
  const row = (await rowOf(page, id, key))!;
  expect(row).toMatchObject({ done: true, solved: true, elapsedMs: 83_000 });
  expect(row.state.moves).toBe(141);
  // reloaded, still finished and still silent
  await page.reload();
  await expect(page.getByTestId('result-bar')).toContainText('Solved');
  await expect(page.getByTestId('sp-deals')).toHaveText('0 deals left');
  expect((await piles()).every((x) => x === 'f')).toBe(true);
  await expect(page.locator('.table.celebrating')).toHaveCount(0);
});
