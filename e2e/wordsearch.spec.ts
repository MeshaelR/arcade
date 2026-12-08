import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createProfile, saveOnServer, uniqueName, profileId } from './helpers';
import logic from '../games/wordsearch/index.ts';
import type { WsPuzzle } from '../games/wordsearch/index.ts';

const SEED = 12345;
const VARIANT = 'normal';
const puzzle: WsPuzzle = logic.generate(SEED, VARIANT);

/** Page coordinates of the centre of a grid cell. */
async function centre(page: Page, cell: number) {
  const box = (await page.getByTestId('ws-grid').boundingBox())!;
  const n = puzzle.size;
  return { x: box.x + ((cell % n) + 0.5) * (box.width / n), y: box.y + (Math.floor(cell / n) + 0.5) * (box.height / n) };
}

async function dragWord(page: Page, i: number, check = true) {
  const w = puzzle.words[i]!;
  const a = await centre(page, w.start);
  const b = await centre(page, w.end);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  // the selected letters ride in a bubble above the grid, out from under the finger
  if (check) await expect(page.getByTestId('ws-bubble')).toHaveText(w.word);
  await page.mouse.up();
  if (check) await expect(page.getByTestId(`ws-word-${w.word}`)).toHaveAttribute('data-found', 'true');
}

const foundCount = (page: Page) => page.locator('[data-testid^="ws-word-"][data-found="true"]').count();

test('word search: play a puzzle to the end (drag, tap-tap, hint), survive a reload, see the completion sheet', async ({ page }) => {
  await createProfile(page, uniqueName('Wsa'));
  const id = await profileId(page);
  await page.goto(`/play/wordsearch?seed=${SEED}&v=${VARIANT}`);
  await expect(page.getByTestId('ws-grid')).toBeVisible();
  await expect(page.getByTestId('ws-title')).toHaveText(puzzle.theme);
  await expect(page.getByTestId('ws-grid').locator('text')).toHaveCount(puzzle.size * puzzle.size);
  expect(puzzle.words).toHaveLength(10);
  await expect(page.getByTestId('ws-count')).toContainText(`0 / ${puzzle.words.length}`);

  // the grid and the word list fit the phone, grid on top, hint button low and at least 44 px tall
  const vp = page.viewportSize()!;
  const grid = (await page.getByTestId('ws-grid').boundingBox())!;
  expect(grid.x).toBeGreaterThanOrEqual(0);
  expect(grid.x + grid.width).toBeLessThanOrEqual(vp.width);
  expect(grid.y + grid.height).toBeLessThan(vp.height * 0.7);
  const hintBox = (await page.getByTestId('ws-hint').boundingBox())!;
  expect(hintBox.height).toBeGreaterThanOrEqual(44);
  expect(hintBox.y + hintBox.height).toBeLessThanOrEqual(vp.height);
  expect(hintBox.y).toBeGreaterThan(grid.y + grid.height);

  // 1. drag
  await dragWord(page, 0);
  await expect(page.getByTestId('ws-count')).toContainText(`1 / ${puzzle.words.length}`);

  // a miss: two letters of nothing in particular count as a try but not a find
  const start = puzzle.words[1]!.start;
  const a = await centre(page, start);
  const b = await centre(page, start + (start % puzzle.size < puzzle.size - 1 ? 1 : -1));
  const before = await foundCount(page);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 3 });
  await page.mouse.up();
  expect(await foundCount(page)).toBe(before);

  // 2. tap the first letter, then the last
  const w1 = puzzle.words[1]!;
  const p1 = await centre(page, w1.start);
  const p2 = await centre(page, w1.end);
  await page.touchscreen.tap(p1.x, p1.y);
  await expect(page.getByTestId('ws-bubble')).toHaveText(w1.word[0]!);
  await page.touchscreen.tap(p2.x, p2.y);
  await expect(page.getByTestId(`ws-word-${w1.word}`)).toHaveAttribute('data-found', 'true');

  // 3. a hint flashes a first letter and is counted
  await page.getByTestId('ws-hint').click();
  await expect(page.getByTestId('ws-hint-ring')).toBeVisible();
  await expect(page.getByTestId('ws-hint-count')).toHaveText('1');

  await dragWord(page, 2);
  expect(await foundCount(page)).toBe(3);

  // 4. the save reaches the server, and a reload restores it
  const key = `wordsearch:random:${VARIANT}:${SEED}`;
  await expect
    .poll(async () => ((await saveOnServer(page, id, key))?.state as { found: number[] } | undefined)?.found?.length ?? 0)
    .toBe(3);
  await page.reload();
  await expect(page.getByTestId('ws-grid')).toBeVisible();
  expect(await foundCount(page)).toBe(3);
  await expect(page.getByTestId('ws-hint-count')).toHaveText('1');
  await expect(page.getByTestId('ws-count')).toContainText(`3 / ${puzzle.words.length}`);
  for (const i of [0, 1, 2]) await expect(page.getByTestId(`ws-found-${i}`)).toHaveCount(1);

  // 5. finish the rest
  for (let i = 3; i < puzzle.words.length; i++) await dragWord(page, i, i < puzzle.words.length - 1);
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  await expect(page.getByTestId('done-time')).toBeVisible();
  await expect(page.getByTestId('done-sheet')).toContainText('Hints');
  await expect(page.getByTestId('done-sheet')).toContainText('1');
  // read-only afterwards
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('ws-hint')).toBeDisabled();
});

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test('word search: mouse and physical keyboard both work', async ({ page }) => {
    await createProfile(page, uniqueName('Wsb'));
    await page.goto(`/play/wordsearch?seed=${SEED}&v=${VARIANT}`);
    await expect(page.getByTestId('ws-grid')).toBeVisible();
    const n = puzzle.size;

    // keyboard: arrows to the first letter, Enter, arrows to the last letter, Enter
    const w = puzzle.words[4]!;
    await page.getByTestId('ws-grid').focus();
    const goTo = async (cur: number, to: number) => {
      const dr = Math.floor(to / n) - Math.floor(cur / n);
      const dc = (to % n) - (cur % n);
      for (let k = 0; k < Math.abs(dr); k++) await page.keyboard.press(dr > 0 ? 'ArrowDown' : 'ArrowUp');
      for (let k = 0; k < Math.abs(dc); k++) await page.keyboard.press(dc > 0 ? 'ArrowRight' : 'ArrowLeft');
      return to;
    };
    let cur = await goTo(0, w.start);
    await page.keyboard.press('Enter');
    cur = await goTo(cur, w.end);
    await expect(page.getByTestId('ws-bubble')).toHaveText(w.word);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId(`ws-word-${w.word}`)).toHaveAttribute('data-found', 'true');
    expect(cur).toBe(w.end);

    // mouse
    await dragWord(page, 0);
    expect(await foundCount(page)).toBe(2);
    // H asks for a hint
    await page.getByTestId('ws-grid').focus();
    await page.keyboard.press('h');
    await expect(page.getByTestId('ws-hint-count')).toHaveText('1');
  });
});
