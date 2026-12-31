import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import { dailySeed } from '../games/core/daily.ts';
import { createProfile, today, uniqueName } from './helpers';

const GAMES = ['guess', 'wordsearch', 'alchemy', 'crossword', 'sudoku', 'mystery', 'klondike', 'spider', 'kindlewood', 'cove'];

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
    if (!['alchemy', 'kindlewood', 'cove'].includes(g)) expect((await page.getByTestId(`random-${g}`).boundingBox())!.height).toBeGreaterThanOrEqual(44);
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
  // the sheet rises 24 px while it opens (the app clips it); measure it once it has settled
  await page.getByTestId('done-sheet').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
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

test('household board with many players: every column is reachable, the game column stays put, no cell wraps', async ({ page, request }) => {
  const me = uniqueName('Bme');
  await createProfile(page, me);
  const myId = await page.evaluate(() => (JSON.parse(localStorage.getItem('arcade.profile') ?? 'null') as { id: string }).id);
  // five more players with results, one of them with a streak and a long name
  const others = ['Ada', 'Bartholomew-Jr', 'Cy', 'Dolores', 'Eliot'].map((n) => uniqueName(n));
  const day = today();
  const yesterday = new Date(Date.parse(`${day}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  let k = 0;
  for (const n of [...others, me]) {
    const pid = n === me ? myId : ((await (await request.post('/api/players', { data: { name: n } })).json()) as { id: string }).id;
    for (const d of [yesterday, day]) {
      for (const g of ['guess', 'sudoku']) {
        const r = await request.post('/api/results', {
          data: [{ id: `bd-${pid}-${g}-${d}-${++k}`, player: pid, game: g, mode: 'daily', variant: g === 'guess' ? 'normal' : 'medium', seed: dailySeed(g, d), genVersion: 1, day: d, solved: true, timeMs: 4000 + k, moves: 5, hints: 0, completedAt: new Date().toISOString() }],
        });
        expect(r.status()).toBe(200);
      }
    }
  }
  await page.reload();
  const scroller = page.getByTestId('board-scroll');
  await expect(scroller).toBeVisible();
  await scroller.scrollIntoViewIfNeeded();

  // "you" comes first, whatever the order people joined in
  const heads = page.locator('[data-testid="board-table"] thead th');
  await expect(heads.nth(1)).toHaveAttribute('data-testid', `board-player-${me}`);

  // no cell wraps: every data cell is one line, however long the name or the time
  const heights = await page.$$eval('[data-testid="board-table"] tbody td', (tds) => tds.map((td) => td.getBoundingClientRect().height));
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(4);
  const wrapped = await page.$$eval('[data-testid="board-table"] td', (tds) =>
    tds.filter((td) => { const v = td.querySelector('.val'); const f = td.querySelector('.fl'); return v && f && Math.abs(v.getBoundingClientRect().top - f.getBoundingClientRect().top) > 6; }).length,
  );
  expect(wrapped).toBe(0);

  // every player's column header can be scrolled fully into the visible part of the board
  const box = (await scroller.boundingBox())!;
  for (const name of [me, ...others]) {
    const th = page.getByTestId(`board-player-${name}`);
    await th.evaluate((e) => e.scrollIntoView({ block: 'nearest', inline: 'center' }));
    const t = (await th.boundingBox())!;
    const gameCol = (await page.locator('[data-testid="board-table"] thead th').first().boundingBox())!;
    expect(t.x + 1).toBeGreaterThanOrEqual(box.x);
    expect(t.x + t.width).toBeLessThanOrEqual(box.x + box.width + 1);
    expect(t.x).toBeGreaterThanOrEqual(gameCol.x + gameCol.width - 1); // not hidden under the sticky game column
  }
  // after scrolling to the far end the game column is still at the left edge, so rows can be told apart
  await scroller.evaluate((e) => (e.scrollLeft = e.scrollWidth));
  const row = (await page.locator('[data-testid="board-table"] tbody th').first().boundingBox())!;
  expect(Math.abs(row.x - box.x)).toBeLessThan(3);
  await noHorizontalScroll(page); // the page itself never scrolls sideways, only the board
});
