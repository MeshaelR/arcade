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
    // no click or Tab first: on a desktop the grid already has the keyboard
    await expect(page.getByTestId('ws-grid')).toBeFocused();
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

test('word search: a second finger on the grid does not hijack a drag', async ({ page }) => {
  await createProfile(page, uniqueName('Wsc'));
  await page.goto(`/play/wordsearch?seed=${SEED}&v=${VARIANT}`);
  await expect(page.getByTestId('ws-grid')).toBeVisible();
  const w = puzzle.words[0]!;
  const a = await centre(page, w.start);
  const b = await centre(page, w.end);
  const other = await centre(page, puzzle.words[5]!.start);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: { x: number; y: number; id: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p) => ({ x: p.x, y: p.y, id: p.id })) });
  const f1 = (p: { x: number; y: number }) => ({ ...p, id: 1 });
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  await touch('touchStart', [f1(a)]);
  await touch('touchMove', [f1(mid)]);
  // a second finger lands elsewhere and lifts again, while the first is still down
  await touch('touchStart', [f1(mid), { ...other, id: 2 }]);
  await touch('touchEnd', [{ ...other, id: 2 }]);
  await touch('touchMove', [f1(b)]);
  await expect(page.getByTestId('ws-bubble')).toHaveText(w.word);
  await touch('touchEnd', [f1(b)]);
  await expect(page.getByTestId(`ws-word-${w.word}`)).toHaveAttribute('data-found', 'true');
  await expect(page.getByTestId('ws-count')).toContainText(`1 / ${puzzle.words.length}`);
});

test('word search: a hint repeated on the same cell lasts its full time', async ({ page }) => {
  await createProfile(page, uniqueName('Wsd'));
  // one word left, so every hint lands on the same cell
  await page.goto(`/play/wordsearch?seed=${SEED}&v=${VARIANT}`);
  await expect(page.getByTestId('ws-grid')).toBeVisible();
  for (let i = 0; i < puzzle.words.length - 1; i++) await dragWord(page, i);
  await page.getByTestId('ws-hint').click();
  await expect(page.getByTestId('ws-hint-ring')).toBeVisible();
  await page.waitForTimeout(2000);
  await page.getByTestId('ws-hint').click();
  await expect(page.getByTestId('ws-hint-count')).toHaveText('2');
  await page.waitForTimeout(1200); // past the first hint's 2.6 s, well inside the second's
  await expect(page.getByTestId('ws-hint-ring')).toBeVisible();
});

test.describe('small phone', () => {
  test.use({ viewport: { width: 360, height: 640 } });

  // seed 10364 hard: a random puzzle (with the seed bar) holding 10-letter words
  test('word search: words stay in their columns and cells stay tappable at 360x640', async ({ page }) => {
    await createProfile(page, uniqueName('Wse'));
    await page.goto('/play/wordsearch?seed=10364&v=hard');
    await expect(page.getByTestId('ws-grid')).toBeVisible();
    const hard = logic.generate(10364, 'hard');
    expect(Math.max(...hard.words.map((x) => x.word.length))).toBeGreaterThanOrEqual(9);
    const over = await page.getByTestId('ws-words').evaluate((ul) =>
      [...ul.querySelectorAll('li')].filter((li) => li.querySelector('.txt')!.getBoundingClientRect().right > li.getBoundingClientRect().right + 0.5).map((li) => li.textContent),
    );
    expect(over).toEqual([]);
    const grid = (await page.getByTestId('ws-grid').boundingBox())!;
    expect(grid.width / 12).toBeGreaterThanOrEqual(26);
    const vp = page.viewportSize()!;
    const hintBox = (await page.getByTestId('ws-hint').boundingBox())!;
    expect(hintBox.y + hintBox.height).toBeLessThanOrEqual(vp.height);
  });
});

test('after a win by touch (tap, tap) the completion sheet closes with Escape, as it does after a mouse win', async ({ page }) => {
  await createProfile(page, uniqueName('Wse'));
  await page.goto(`/play/wordsearch?seed=${SEED}&v=${VARIANT}`);
  await expect(page.getByTestId('ws-grid')).toBeVisible();
  for (const [i, w] of puzzle.words.entries()) {
    const p1 = await centre(page, w.start);
    const p2 = await centre(page, w.end);
    await page.touchscreen.tap(p1.x, p1.y);
    await expect(page.getByTestId('ws-bubble')).toHaveText(w.word[0]!);
    await page.touchscreen.tap(p2.x, p2.y);
    if (i < puzzle.words.length - 1) await expect(page.getByTestId(`ws-word-${w.word}`)).toHaveAttribute('data-found', 'true');
  }
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  // the click that follows the winning tap lands on the new backdrop; it must not take the keyboard away from the sheet
  await page.waitForTimeout(600);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('done-sheet')).toHaveCount(0);
});
