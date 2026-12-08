import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createProfile, uniqueName } from './helpers';
import { dealFor } from '../games/spider/deal.ts';
import { initialState, play, rankTargets } from '../games/spider/rules.ts';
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
      await page.waitForTimeout(500); // let the landing and deal animations finish before measuring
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
