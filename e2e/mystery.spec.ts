import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import game from '../games/mystery/index.ts';
import { createProfile, uniqueName } from './helpers';

// Alibi is played for real here: the solution is derived from the game logic (same seed, same variant),
// then entered through the UI exactly as a player would (tap = cross, tap again = tick).

const SEED = 48213;
const VARIANT = 'normal';
const puzzle = game.generate(SEED, VARIANT);
const url = `/play/mystery?seed=${SEED}&v=${VARIANT}`;
const cell = (page: Page, b: number, s: number, v: number) => page.getByTestId(`cell-${b}-${s}-${v}`);

async function tick(page: Page, b: number, s: number, v: number) {
  await cell(page, b, s, v).click(); // cross
  await cell(page, b, s, v).click(); // tick
  await expect(cell(page, b, s, v)).toHaveAttribute('data-mark', '2');
}

const innocents = [...Array(puzzle.n).keys()].filter((i) => i !== puzzle.culprit);
async function accuseSuspect(page: Page, i: number) {
  await page.getByTestId('accuse-open').click();
  await expect(page.getByTestId('accuse-sheet')).toBeVisible();
  await page.getByTestId(`accuse-s-${i}`).click();
  await page.getByTestId('accuse-confirm').click();
}

test('plays a case to the end: fill the grid, reload mid-game, wrong then right accusation', async ({ page }) => {
  await createProfile(page, uniqueName('Det'));
  await page.goto(url);
  await expect(page.getByTestId('alibi')).toBeVisible();
  await expect(page.getByTestId('crime')).toContainText(puzzle.crime);
  await expect(page.getByTestId('block-0')).toBeVisible();
  expect(await page.locator('[data-testid^="clue-"]').count()).toBe(puzzle.clues.length);

  // first block: tick the whole solution row by row
  for (let s = 0; s < puzzle.n; s++) await tick(page, 0, s, puzzle.solution[0]![s]!);
  // a tick crosses out the rest of its row and column (shown, not typed)
  const v0 = puzzle.solution[0]![0]!;
  const other = (v0 + 1) % puzzle.n;
  await expect(cell(page, 0, 0, other)).toHaveAttribute('data-mark', '1');
  await expect(cell(page, 1, 0, 0)).toHaveAttribute('data-mark', '0'); // other blocks untouched

  // strike a clue off, use undo and a hint
  await page.getByTestId('clue-1').click();
  await expect(page.getByTestId('clue-1')).toHaveAttribute('aria-pressed', 'true');
  await cell(page, 1, 0, 0).click();
  await expect(cell(page, 1, 0, 0)).toHaveAttribute('data-mark', '1');
  await page.getByTestId('undo').click();
  await expect(cell(page, 1, 0, 0)).toHaveAttribute('data-mark', '0');

  // reload mid-game: the save restores marks and struck clues
  await page.reload();
  await expect(page.getByTestId('alibi')).toBeVisible();
  for (let s = 0; s < puzzle.n; s++) await expect(cell(page, 0, s, puzzle.solution[0]![s]!)).toHaveAttribute('data-mark', '2');
  await expect(cell(page, 0, 0, other)).toHaveAttribute('data-mark', '1');
  await expect(page.getByTestId('clue-1')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('undo')).toBeEnabled();

  // remaining blocks
  for (let b = 1; b < puzzle.cats.length; b++) for (let s = 0; s < puzzle.n; s++) await tick(page, b, s, puzzle.solution[b]![s]!);

  // a wrong accusation costs a strike and the case stays open
  await accuseSuspect(page, innocents[0]!);
  await expect(page.getByTestId('strikes')).toHaveAttribute('aria-label', '1 of 3 wrong accusations');
  await expect(page.getByTestId('done-sheet')).toHaveCount(0);
  await expect(page.getByTestId('alibi-bar')).toBeVisible();
  // the cleared suspect cannot be accused twice
  await page.getByTestId('accuse-open').click();
  await expect(page.getByTestId(`accuse-s-${innocents[0]}`)).toBeDisabled();
  await page.keyboard.press('Escape');

  // the right one closes the case
  await accuseSuspect(page, puzzle.culprit);
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  await expect(page.getByTestId('done-sheet')).toContainText('Solved!');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('epilogue')).toContainText(puzzle.suspects[puzzle.culprit]!.name);
  await expect(page.getByTestId('epilogue')).toContainText(puzzle.epilogue);
  await expect(page.getByTestId('alibi-bar')).toHaveCount(0);
  await expect(cell(page, 0, 0, 0)).toBeDisabled(); // read-only once the case is closed
});

test('three wrong accusations close the case and reveal the answer', async ({ page }) => {
  await createProfile(page, uniqueName('Wrg'));
  await page.goto(url);
  for (let k = 0; k < 3; k++) {
    await accuseSuspect(page, innocents[k]!);
    if (k < 2) await expect(page.getByTestId('strikes')).toHaveAttribute('aria-label', `${k + 1} of 3 wrong accusations`);
  }
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  await expect(page.getByTestId('done-sheet')).toContainText('Finished');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('epilogue')).toContainText('Case closed');
  await expect(page.getByTestId('epilogue')).toContainText(`${puzzle.suspects[puzzle.culprit]!.name} did it`);
});

test('a hint ticks one true square and is counted', async ({ page }) => {
  await createProfile(page, uniqueName('Hnt'));
  await page.goto(url);
  await page.getByTestId('hint').click();
  await expect(page.getByTestId('hint')).toContainText('1');
  const first = { b: 0, s: 0, v: puzzle.solution[0]![0]! };
  await expect(cell(page, first.b, first.s, first.v)).toHaveAttribute('data-mark', '2');
  await page.getByTestId('undo').click();
  await expect(cell(page, first.b, first.s, first.v)).toHaveAttribute('data-mark', '0');
});

test('phone layout: 44 px cells that fit at 360 px, vertical scrolling allowed, light and dark', async ({ page }) => {
  await createProfile(page, uniqueName('Lay'));
  const hard = game.generate(SEED, 'hard');
  for (const [w, h] of [[360, 640], [390, 844], [430, 932]] as const) {
    await page.setViewportSize({ width: w, height: h });
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`/play/mystery?seed=${SEED}&v=hard`);
      await expect(page.getByTestId('alibi')).toBeVisible();
      const box = (await cell(page, 0, 0, hard.n - 1).boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(w);
      const overflow = await page.getByTestId('alibi-scroll').evaluate((e) => e.scrollWidth - e.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      expect(await page.locator('.boards').evaluate((e) => getComputedStyle(e).touchAction)).toBe('pan-y');
      // the bar's buttons are reachable and big enough
      for (const id of ['undo', 'hint', 'accuse-open']) expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  }
});

/** A hard case whose time columns run to midnight (the longest header the board has to fit). */
function midnightSeed(): number {
  for (let sd = 55555; sd < 55555 + 400; sd++) {
    const q = game.generate(sd, 'hard');
    if (q.timeCat && q.cats[q.timeCat - 1]!.values.some((v) => v.name === 'midnight')) return sd;
  }
  throw new Error('no midnight case found');
}

async function inView(page: Page, id: string): Promise<{ top: number; bottom: number; left: number; right: number }> {
  const box = (await page.getByTestId(id).boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.y, `${id} top`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${id} bottom`).toBeLessThanOrEqual(vp.height);
  return { top: box.y, bottom: box.y + box.height, left: box.x, right: box.x + box.width };
}

test('a clue stays in view while the third block is on screen (390x844)', async ({ page }) => {
  await createProfile(page, uniqueName('Stk'));
  await page.goto(url);
  await expect(page.getByTestId('alibi')).toBeVisible();
  const last = puzzle.cats.length - 1;
  await page.getByTestId(`cell-${last}-0-0`).evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const clue = await inView(page, 'clue-0');
  const c = await inView(page, `cell-${last}-0-0`);
  const sticky = (await page.getByTestId('clues-sticky').boundingBox())!;
  expect(c.top, 'the square is not hidden behind the clue panel').toBeGreaterThanOrEqual(sticky.y + sticky.height - 1);
  expect(clue.bottom).toBeLessThanOrEqual(sticky.y + sticky.height);
  // the clue can still be struck off from down here, and a mark can still be made
  await page.getByTestId('clue-0').click();
  await expect(page.getByTestId('clue-0')).toHaveAttribute('aria-pressed', 'true');
  await cell(page, last, 0, 0).click();
  await expect(cell(page, last, 0, 0)).toHaveAttribute('data-mark', '1');
  // the clue list is its own short scroll area, not a wall of text
  const list = (await page.getByTestId('clues-list').boundingBox())!;
  expect(list.height).toBeLessThanOrEqual(844 * 0.3 + 1);
});

test('short phone: one clue at a time with arrows, headers fit at 360 px', async ({ page }) => {
  await createProfile(page, uniqueName('Sht'));
  const seed = midnightSeed();
  const hard = game.generate(seed, 'hard');
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto(`/play/mystery?seed=${seed}&v=hard`);
  await expect(page.getByTestId('alibi')).toBeVisible();
  // a 640 px screen starts in the compact view
  await expect(page.getByTestId('one-given')).toBeVisible();
  await page.getByTestId('clues-next').click();
  await expect(page.getByTestId('clue-0')).toBeVisible();
  await expect(page.getByTestId('clue-0')).toContainText(hard.clues[0]!.text);
  await page.getByTestId('clues-next').click();
  await expect(page.getByTestId('clue-1')).toContainText(hard.clues[1]!.text);
  await page.getByTestId('clues-prev').click();
  await expect(page.getByTestId('clue-0')).toBeVisible();
  const last = hard.cats.length - 1;
  await page.getByTestId(`cell-${last}-0-0`).evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await inView(page, 'clue-0');
  const c = await inView(page, `cell-${last}-0-0`);
  const sticky = (await page.getByTestId('clues-sticky').boundingBox())!;
  expect(c.top).toBeGreaterThanOrEqual(sticky.y + sticky.height - 1);
  // every header label fits its column: no "midn…", nothing clipped
  const clipped = await page.locator('.colh .l').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));
  expect(clipped).toEqual([]);
  await expect(page.locator('.colh.time .l', { hasText: '12 am' }).first()).toBeVisible();
  // the full list is one tap away
  await page.getByTestId('clues-toggle').click();
  await expect(page.getByTestId('clues-list')).toBeVisible();
  expect(await page.locator('[data-testid^="clue-"]').filter({ hasText: /./ }).count()).toBeGreaterThanOrEqual(hard.clues.length);
});

test('desktop: mouse and keyboard', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await createProfile(page, uniqueName('Dsk'));
  await page.goto(url);
  // the shell keeps one column, so on a desktop the clue panel sticks above the board as on a phone
  await cell(page, puzzle.cats.length - 1, 0, 0).evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await inView(page, 'clue-0');
  await inView(page, `cell-${puzzle.cats.length - 1}-0-0`);
  await page.getByTestId('block-0').evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const sol = puzzle.solution[0]!;
  // mouse: click twice -> tick
  await cell(page, 0, 0, sol[0]!).click();
  await cell(page, 0, 0, sol[0]!).click();
  await expect(cell(page, 0, 0, sol[0]!)).toHaveAttribute('data-mark', '2');
  // keyboard: arrows move between squares, Enter / Space change them
  await cell(page, 0, 1, 0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(cell(page, 0, 1, 1)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(cell(page, 0, 2, 1)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(cell(page, 0, 2, 0)).toBeFocused();
  await page.keyboard.press('Enter');
  const mark = await cell(page, 0, 2, 0).getAttribute('data-mark');
  expect(mark).not.toBe('0');
  await page.keyboard.press('Space');
  // Ctrl+Z undoes the last mark
  await page.keyboard.press('Control+z');
  await expect(cell(page, 0, 2, 0)).toHaveAttribute('data-mark', mark!);
  await page.keyboard.press('Control+z');
  await expect(cell(page, 0, 2, 0)).toHaveAttribute('data-mark', /^[01]$/);
  // accuse from the keyboard
  await page.getByTestId('accuse-open').focus();
  await page.keyboard.press('Enter');
  await page.getByTestId(`accuse-s-${puzzle.culprit}`).click();
  await page.getByTestId('accuse-confirm').click();
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  expect(problems).toEqual([]);
  await ctx.close();
});
