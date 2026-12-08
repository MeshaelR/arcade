import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import { createProfile, uniqueName } from './helpers';

const GAMES = ['guess', 'wordsearch', 'alchemy', 'crossword', 'sudoku', 'mystery', 'klondike', 'spider'];

async function noHorizontalScroll(page: Page) {
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, iw: window.innerWidth }));
  expect(m.sw).toBeLessThanOrEqual(m.iw);
  expect(m.cw).toBeLessThanOrEqual(m.iw);
}

test('home: no horizontal scroll, every tile visible with 44px targets', async ({ page }) => {
  const vw = page.viewportSize()!.width;
  await createProfile(page, uniqueName('Vw'));
  await noHorizontalScroll(page);
  for (const g of GAMES) {
    const tile = page.getByTestId(`tile-${g}`);
    await tile.scrollIntoViewIfNeeded();
    await expect(tile).toBeVisible();
    const b = (await tile.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(vw + 0.5);
    expect(b.height).toBeGreaterThan(80);
    const main = (await page.getByTestId(`play-${g}`).boundingBox())!;
    expect(main.height).toBeGreaterThanOrEqual(44);
    if (g !== 'alchemy') expect((await page.getByTestId(`random-${g}`).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await noHorizontalScroll(page);
});

test('game shell: fits the viewport with header and play area', async ({ page }) => {
  const { width, height } = page.viewportSize()!;
  await createProfile(page, uniqueName('Vs'));
  await page.goto('/play/demo?seed=12345&v=a');
  await expect(page.getByTestId('stub-finish')).toBeVisible();
  await noHorizontalScroll(page);
  const shell = (await page.getByTestId('game-shell').boundingBox())!;
  expect(shell.y + shell.height).toBeLessThanOrEqual(height + 1);
  expect(shell.width).toBeLessThanOrEqual(width);
  const fin = (await page.getByTestId('stub-finish').boundingBox())!;
  expect(fin.y + fin.height).toBeLessThanOrEqual(height);
  expect(fin.height).toBeGreaterThanOrEqual(44);
  // the bar under the header (variant picker, copy link) keeps 44 px targets
  for (const id of ['variant-select', 'copy-link']) expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // the completion sheet fits too
  await page.getByTestId('stub-finish').click();
  const sheet = (await page.getByTestId('done-sheet').boundingBox())!;
  expect(sheet.y).toBeGreaterThanOrEqual(0);
  expect(sheet.y + sheet.height).toBeLessThanOrEqual(height + 1);
  await noHorizontalScroll(page);
});

test('kit: the keyboard and board fit without scrolling', async ({ page }) => {
  const { width, height } = page.viewportSize()!;
  await createProfile(page, uniqueName('Vk'));
  await page.goto('/kit');
  await noHorizontalScroll(page);
  const kb = (await page.getByTestId('keyboard').boundingBox())!;
  expect(kb.y + kb.height).toBeLessThanOrEqual(height + 1);
  expect(kb.width).toBeLessThanOrEqual(width);
  const grid = (await page.getByTestId('board-grid').boundingBox())!;
  expect(grid.width).toBeGreaterThan(100);
});
