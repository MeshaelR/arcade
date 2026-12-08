import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createProfile, uniqueName } from './helpers';
import { dealFor } from '../games/spider/deal.ts';
import { initialState, isMovable, play, rankTargets } from '../games/spider/rules.ts';
import type { Action, SpiderState } from '../games/spider/rules.ts';
import { solveDeal } from '../games/spider/solver.ts';

// Plays a real 1-suit deal to the end through the UI: the solution is derived here from the game logic
// (games/spider/solver.ts) and executed with taps, cycling a card's tap to the destination the solver wants.

const card = (page: Page, col: number, idx: number) => page.getByTestId(`card-${col}-${idx}`);
/** The visible strip of a fanned card is its top edge; the middle of a card is covered by the next one. */
const tap = (page: Page, col: number, idx: number) => card(page, col, idx).click({ position: { x: 8, y: 6 }, force: true });

async function snapshot(page: Page): Promise<string> {
  return page.evaluate(() => {
    const cards = [...document.querySelectorAll<HTMLElement>('[data-testid^="card-"]')].map((e) => `${e.dataset.testid}:${e.dataset.card ?? 'x'}`);
    const stock = document.querySelector('[data-testid="spider-stock"]')?.textContent ?? '';
    const found = document.querySelector('[data-testid="spider-found"]')?.getAttribute('aria-label') ?? '';
    return `${cards.join(',')}|${stock}|${found}`;
  });
}

async function doAction(page: Page, s: SpiderState, stock: number[], a: Action): Promise<SpiderState> {
  if (a.kind === 'deal') {
    await page.getByTestId('spider-deal').click();
    // the new cards slide in; a tap aimed at where a card will rest has to wait for it to get there
    await page.waitForFunction(() => document.getAnimations().length === 0);
    return play(stock, s, a)!;
  }
  const dests = rankTargets(s, a.from, a.idx);
  const k = dests.indexOf(a.to);
  expect(k, `destination ${a.to} is offered for ${a.from}:${a.idx}`).toBeGreaterThanOrEqual(0);
  const n = (s.cols[a.from] as number[]).length - a.idx;
  await page.keyboard.press('Escape'); // a tap on the run just moved would cycle its destination; Escape ends that
  const completes = (t: number) => play(stock, s, { kind: 'move', from: a.from, idx: a.idx, to: t })!.found.length > s.found.length;
  if (dests.slice(0, k).some(completes)) {
    // a tap on the way would finish a run and take the cards off the table: use select (shift-click), then tap the column
    await card(page, a.from, a.idx).click({ position: { x: 8, y: 6 }, modifiers: ['Shift'], force: true });
    await expect(card(page, a.from, a.idx)).toHaveClass(/sel/);
    await page.getByTestId(`col-${a.to}`).click({ position: { x: 4, y: 4 }, force: true });
    return play(stock, s, a)!;
  }
  await tap(page, a.from, a.idx);
  // each further tap on the run (now sitting on the previous destination) tries the next destination
  for (let j = 0; j < k; j++) {
    const at = play(stock, s, { kind: 'move', from: a.from, idx: a.idx, to: dests[j] as number })!;
    const dest = dests[j] as number;
    await tap(page, dest, (at.cols[dest] as number[]).length - n);
  }
  return play(stock, s, a)!;
}

test('plays a 1-suit deal to the completion sheet, and the save survives a reload mid-game', async ({ page }) => {
  test.setTimeout(180_000);
  await createProfile(page, uniqueName('Spi'));
  await page.goto('/play/spider?seed=48213&v=s1');
  await expect(page.getByTestId('spider-table')).toBeVisible();
  await expect(page.getByTestId('card-9-4')).toBeVisible();

  // the deal on screen, and the solver's winning line for it
  const dealSeed = Number(await page.getByTestId('spider').getAttribute('data-deal'));
  expect(dealSeed).toBeGreaterThan(0);
  const d = dealFor(dealSeed, 1);
  const solved = solveDeal(d.cols, d.stock, 1);
  expect(solved, 'the offered deal is winnable').not.toBeNull();
  const actions = solved!.actions;
  expect(actions.length).toBeGreaterThan(50);

  // phone fit: no scrolling anywhere, the buttons are big enough, the deal pile counts down from 5
  const fit = await page.evaluate(() => {
    const t = document.querySelector('[data-testid="spider-table"]') as HTMLElement;
    return { sw: document.documentElement.scrollWidth, iw: window.innerWidth, th: t.scrollHeight, ch: t.clientHeight, tw: t.scrollWidth, cw: t.clientWidth };
  });
  expect(fit.sw).toBeLessThanOrEqual(fit.iw);
  expect(fit.th).toBeLessThanOrEqual(fit.ch);
  expect(fit.tw).toBeLessThanOrEqual(fit.cw);
  for (const id of ['spider-undo', 'spider-hint', 'spider-deal']) expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByTestId('spider-stock')).toHaveText('5');

  let s = initialState(d.cols);
  const half = Math.floor(actions.length / 2);
  let before = '';
  for (let i = 0; i < actions.length; i++) {
    s = await doAction(page, s, d.stock, actions[i] as Action);
    if (i === 15) {
      await page.waitForTimeout(750); // let the landing and deal animations finish before measuring
      // every fanned face-up card keeps a 28 px tappable strip, mid-game too
      const strips = await page.evaluate(() => {
        const out: number[] = [];
        for (let c = 0; c < 10; c++) {
          const cards = [...document.querySelectorAll<HTMLElement>(`[data-testid^="card-${c}-"]`)].filter((e) => e.dataset.card);
          for (let i = 0; i + 1 < cards.length; i++) out.push(cards[i + 1]!.getBoundingClientRect().top - cards[i]!.getBoundingClientRect().top);
        }
        return out;
      });
      expect(strips.length).toBeGreaterThan(0);
      for (const h of strips) expect(h).toBeGreaterThanOrEqual(27.5);
    }
    if (i === half) {
      before = await snapshot(page);
      await expect(page.getByTestId('spider-msg')).toContainText(`${s.moves} move`);
      await page.reload();
      await expect(page.getByTestId('spider-table')).toBeVisible();
      await expect(page.getByTestId('card-9-0')).toBeVisible();
      expect(await snapshot(page)).toBe(before); // the save restored exactly
      await expect(page.getByTestId('spider-msg')).toContainText(`${s.moves} move`);
    }
  }
  expect(s.found).toHaveLength(8);

  await expect(page.getByTestId('done-sheet')).toBeVisible();
  await expect(page.getByTestId('done-sheet')).toContainText('Solved!');
  await expect(page.getByTestId('done-sheet')).toContainText(String(s.moves));
  await expect(page.getByTestId('done-time')).toBeVisible();
});

test('feedback and hit-testing: messages retire, Deal does not steal taps, selection beats the hint outline', async ({ page }) => {
  await createProfile(page, uniqueName('Spi'));
  await page.goto('/play/spider?seed=48213&v=s1');
  await expect(page.getByTestId('spider-table')).toBeVisible();
  await expect(page.getByTestId('card-9-4')).toBeVisible();
  const d = dealFor(Number(await page.getByTestId('spider').getAttribute('data-deal')), 1);
  const s0 = initialState(d.cols);
  const msg = page.getByTestId('spider-msg');

  // an error message is gone as soon as the next action succeeds
  const dead = s0.cols.findIndex((c, i) => rankTargets(s0, i, c.length - 1).length === 0);
  const live = s0.cols.findIndex((c, i) => rankTargets(s0, i, c.length - 1).length > 0);
  expect(dead).toBeGreaterThanOrEqual(0);
  expect(live).toBeGreaterThanOrEqual(0);
  await tap(page, dead, (s0.cols[dead] as number[]).length - 1);
  await expect(msg).toContainText('No place');
  await tap(page, live, (s0.cols[live] as number[]).length - 1);
  await expect(msg).toContainText('1 move');
  await expect(msg).not.toContainText('No place');
  await page.getByTestId('spider-undo').click();
  await expect(msg).toContainText('2 moves');

  // Hint outlines a run; picking that run up shows the selection outline instead
  await page.getByTestId('spider-hint').click();
  const hinted = page.locator('.card.hint').first();
  await expect(hinted).toBeVisible();
  await hinted.click({ position: { x: 8, y: 6 }, modifiers: ['Shift'], force: true });
  await expect(page.locator('.card.sel').first()).toBeVisible();
  await expect(page.locator('.card.sel.hint')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // a tap right after Deal lands on the card it points at, not on the card still sliding in above it
  await page.getByTestId('spider-deal').click();
  const after = play(d.stock, s0, { kind: 'deal' })!;
  const c = after.cols.findIndex((col) => col.length >= 3 && !isMovable(col, after.down[after.cols.indexOf(col)] as number, col.length - 2));
  expect(c).toBeGreaterThanOrEqual(0);
  const under = (after.cols[c] as number[]).length - 2;
  const box = (await card(page, c, under).boundingBox())!;
  await page.mouse.click(box.x + 8, box.y + 8);
  await expect(msg).toContainText('Only a run');
  await page.waitForTimeout(500);
  await expect(card(page, c, under + 1)).not.toHaveClass(/sel/);
});

test('keyboard: the cursor travels with the run, so a second Enter tries the next column', async ({ page }) => {
  await createProfile(page, uniqueName('Spi'));
  await page.goto('/play/spider?seed=48213&v=s1');
  await expect(page.getByTestId('card-9-4')).toBeVisible();
  const d = dealFor(Number(await page.getByTestId('spider').getAttribute('data-deal')), 1);
  const s0 = initialState(d.cols);
  const multi = s0.cols.findIndex((c, i) => rankTargets(s0, i, c.length - 1).length > 1);
  const col = multi >= 0 ? multi : s0.cols.findIndex((c, i) => rankTargets(s0, i, c.length - 1).length > 0);
  expect(col).toBeGreaterThanOrEqual(0);
  const dests = rankTargets(s0, col, (s0.cols[col] as number[]).length - 1);
  await page.getByTestId('spider-table').focus();
  for (let i = 0; i < Math.max(col, 1); i++) await page.keyboard.press(col === 0 ? 'ArrowLeft' : 'ArrowRight');
  await expect(page.locator(`[data-testid^="card-${col}-"].cursor`)).toHaveCount(1);
  await page.keyboard.press('Enter');
  const msg = page.getByTestId('spider-msg');
  await expect(msg).not.toContainText('Only a run');
  const dest = dests[0] as number;
  await expect(page.locator(`[data-testid^="card-${dest}-"].cursor`)).toHaveCount(1);
  if (dests.length > 1) {
    await page.keyboard.press('Enter');
    await expect(msg).not.toContainText('Only a run');
    await expect(page.locator(`[data-testid^="card-${dests[1]}-"].cursor`)).toHaveCount(1);
  }
});
