import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createProfile, profileId, saveOnServer, uniqueName } from './helpers';

// The e2e tsconfig is shared and has no JSON support, so the game logic (which imports its clue bank) is loaded
// through a variable specifier: the solution below comes from the real generator, not from the page.
interface Puzzle {
  solution: string;
  entries: { num: number; dir: 0 | 1; start: number; len: number; answer: string; clue: string }[];
}
async function puzzleFor(seed: number): Promise<Puzzle> {
  const spec = '../games/crossword/index.ts';
  const logic = (await import(spec)).default as { generate(seed: number, variant: string): Puzzle };
  return logic.generate(seed, 'mini');
}

const SEED = 48213;
const URL = `/play/crossword?seed=${SEED}&v=mini`;
const cell = (page: Page, i: number) => page.getByTestId(`cell-${i}`);
const key = (page: Page, ch: string) => page.locator(`[data-key="${ch}"]`);
const white = (p: Puzzle) => [...p.solution].flatMap((c, i) => (c === '#' ? [] : [i]));

async function typeCell(page: Page, p: Puzzle, i: number) {
  await cell(page, i).click();
  await key(page, p.solution[i] as string).click();
}

test('plays a puzzle to completion through the keyboard and sees the completion sheet', async ({ page }) => {
  const p = await puzzleFor(SEED);
  await createProfile(page, uniqueName('Cro'));
  await page.goto(URL);
  await expect(page.getByTestId('crossword')).toBeVisible();
  await expect(page.getByTestId('clue-text')).toHaveText(p.entries[0]!.clue);

  // typing along an entry auto-advances: the whole first across word goes in with no taps between letters
  const first = p.entries[0]!;
  await expect(cell(page, first.start)).toHaveAttribute('aria-current', 'true'); // the cursor starts on the first clue
  for (const ch of first.answer) await key(page, ch).click();
  for (let k = 0; k < first.len; k++) await expect(cell(page, first.start + k)).toHaveAttribute('data-letter', first.answer[k]!);
  // the entry is full, so the cursor jumped to another clue
  await expect(page.getByTestId('clue-text')).not.toHaveText(first.clue);

  // the grid is on top, the keyboard is low, and nothing needs scrolling
  const grid = (await page.getByTestId('board-grid').boundingBox())!;
  const kb = (await page.getByTestId('keyboard').boundingBox())!;
  expect(grid.y + grid.height).toBeLessThanOrEqual(kb.y);
  expect(kb.y).toBeGreaterThan(844 / 2);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)).toBe(true);

  for (const i of white(p)) await typeCell(page, p, i);
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  await expect(page.getByTestId('done-time')).toBeVisible();
  await expect(page.getByTestId('done-sheet')).toContainText('Hints');
  await page.keyboard.press('Escape');
  await expectReviewable(page, p);
});

test('tap switches direction, clue arrows and the list move the cursor, check and reveal count as hints', async ({ page }) => {
  const p = await puzzleFor(SEED);
  await createProfile(page, uniqueName('Hlp'));
  await page.goto(URL);
  const a = p.entries[0]!;
  const text = page.getByTestId('clue-text');

  await expect(text).toHaveText(a.clue);
  await cell(page, a.start).click(); // the cursor already sits here: tapping again switches direction
  const crossing = p.entries.find((e) => e.dir === 1 && e.start <= a.start && (a.start - e.start) % 5 === 0 && e.start + (e.len - 1) * 5 >= a.start)!;
  await expect(text).toHaveText(crossing.clue);
  await expect(cell(page, a.start)).toHaveAttribute('aria-current', 'true');

  await page.getByTestId('clue-next').click();
  await expect(text).not.toHaveText(crossing.clue);
  await page.getByTestId('clue-prev').click();
  await expect(text).toHaveText(crossing.clue);

  // the list jumps to any clue
  await page.getByTestId('open-clues').click();
  const last = p.entries.length - 1;
  await page.getByTestId(`clue-row-${last}`).click();
  await expect(text).toHaveText(p.entries[last]!.clue);

  // a wrong letter is flagged by Check, which costs a hint; Reveal fills the right one
  const target = white(p)[0]!;
  const wrong = p.solution[target] === 'q' ? 'z' : 'q';
  await cell(page, target).click();
  await key(page, wrong).click();
  await expect(cell(page, target)).toHaveAttribute('data-letter', wrong);
  await page.getByTestId('open-check').click();
  await page.getByTestId('check-grid').click();
  await expect(cell(page, target)).toHaveClass(/wrong/);
  await cell(page, target).click();
  await page.getByTestId('open-reveal').click();
  await page.getByTestId('reveal-letter').click();
  await expect(cell(page, target)).toHaveAttribute('data-letter', p.solution[target]!);
  await expect(cell(page, target)).toHaveClass(/shown/);
  await expect(cell(page, target)).not.toHaveClass(/wrong/);

  // finish the rest: the sheet reports the two hints
  for (const i of white(p)) if (i !== target) await typeCell(page, p, i);
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  await expect(page.getByTestId('done-sheet')).toContainText('2');
});

test('physical keyboard: letters, arrows, space, tab and backspace', async ({ page }) => {
  const p = await puzzleFor(SEED);
  await createProfile(page, uniqueName('Kbd'));
  await page.goto(URL);
  const a = p.entries[0]!;
  const text = page.getByTestId('clue-text');
  await expect(text).toHaveText(a.clue);

  await page.keyboard.press('Space'); // toggles direction
  await expect(text).not.toHaveText(a.clue);
  await page.keyboard.press('Space');
  await expect(text).toHaveText(a.clue);

  await page.keyboard.press('Tab'); // next clue
  await expect(text).toHaveText(p.entries[1]!.clue);
  await page.keyboard.press('Shift+Tab');
  await expect(text).toHaveText(a.clue);

  await page.keyboard.type(a.answer.slice(0, 2));
  await expect(cell(page, a.start)).toHaveAttribute('data-letter', a.answer[0]!);
  await expect(cell(page, a.start + 1)).toHaveAttribute('data-letter', a.answer[1]!);
  await page.keyboard.press('Backspace'); // cursor is on the empty third cell: steps back and clears
  await expect(cell(page, a.start + 1)).toHaveAttribute('data-letter', '');
  await expect(cell(page, a.start + 1)).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(cell(page, a.start + 2)).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('ArrowDown'); // first press only turns the cursor
  await expect(cell(page, a.start + 2)).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(cell(page, a.start + 7)).toHaveAttribute('aria-current', 'true');
});

test('a game in progress survives a reload', async ({ page }) => {
  const p = await puzzleFor(SEED);
  const id = (await createProfile(page, uniqueName('Rel')), await profileId(page));
  await page.goto(URL);
  const cells = white(p).slice(0, 4);
  for (const i of cells) await typeCell(page, p, i);
  const cursor = () => page.evaluate(() => document.querySelector('[aria-current="true"]')?.getAttribute('data-testid'));
  const before = await cursor();
  expect(before).toMatch(/^cell-\d+$/);
  await expect
    .poll(async () => {
      const row = await saveOnServer(page, id, `crossword:random:mini:${SEED}`);
      return (row?.state as { g?: string } | undefined)?.g?.replaceAll('.', '').replaceAll('#', '').length ?? 0;
    })
    .toBe(4);

  await page.reload();
  await expect(page.getByTestId('crossword')).toBeVisible();
  for (const i of cells) await expect(cell(page, i)).toHaveAttribute('data-letter', p.solution[i]!);
  expect(await cursor()).toBe(before); // the cursor comes back where it was
  const rest = white(p).filter((i) => !cells.includes(i));
  for (const i of rest) await typeCell(page, p, i);
  await expect(page.getByTestId('done-sheet')).toBeVisible();

  // a finished puzzle reopens read-only: no edits, but the cursor, the arrows and the clue list still work
  await page.reload();
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  await page.keyboard.press('Escape');
  await expectReviewable(page, p);
});

/** After completion: letters are locked, but the cursor and clue navigation still respond. */
async function expectReviewable(page: Page, p: Puzzle) {
  const text = page.getByTestId('clue-text');
  const target = white(p)[3]!;
  await expect(key(page, 'a')).toBeDisabled();
  await expect(page.getByTestId('open-check')).toBeDisabled();
  await expect(page.getByTestId('clue-next')).toBeEnabled();
  await cell(page, target).click();
  await expect(cell(page, target)).toHaveAttribute('aria-current', 'true');
  const before = await text.textContent();
  await page.getByTestId('clue-next').click();
  await expect(text).not.toHaveText(before!);
  await page.getByTestId('open-clues').click();
  await page.getByTestId('clue-row-0').click();
  await expect(text).toHaveText(p.entries[0]!.clue);
  await expect(cell(page, white(p)[0]!)).toHaveAttribute('data-letter', p.solution[white(p)[0]!]!); // nothing was edited
}

test('a full grid with a wrong letter says so, once, without costing a hint', async ({ page }) => {
  const p = await puzzleFor(SEED);
  await createProfile(page, uniqueName('Wrg'));
  await page.goto(URL);
  const cells = white(p);
  const last = cells.at(-1)!;
  for (const i of cells.slice(0, -1)) await typeCell(page, p, i);
  await expect(page.getByText('All filled in, but something is not right yet')).toHaveCount(0);
  await cell(page, last).click();
  await key(page, p.solution[last] === 'q' ? 'z' : 'q').click();
  await expect(page.getByText('All filled in, but something is not right yet')).toBeVisible();
  await expect(page.getByTestId('done-sheet')).toHaveCount(0);
  // fixing it finishes the puzzle with no hints
  await key(page, p.solution[last]!).click();
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  await expect(page.getByTestId('done-sheet')).toContainText(/Hints\s*0/);
});

test('fixing a letter in a finished word stays in that word, and Backspace undoes a last-letter typo', async ({ page }) => {
  const p = await puzzleFor(SEED);
  await createProfile(page, uniqueName('Fix'));
  await page.goto(URL);
  const first = p.entries[0]!;
  const text = page.getByTestId('clue-text');
  const wrong = (ch: string) => (ch === 'q' ? 'z' : 'q');

  // a typo in the last letter: the cursor has jumped on, and Backspace comes back and clears exactly that letter
  const lastCell = first.start + first.len - 1;
  for (const ch of first.answer.slice(0, -1)) await key(page, ch).click();
  await key(page, wrong(first.answer.at(-1)!)).click();
  await expect(cell(page, lastCell)).toHaveAttribute('data-letter', wrong(first.answer.at(-1)!));
  await expect(text).not.toHaveText(first.clue);
  await page.keyboard.press('Backspace');
  await expect(cell(page, lastCell)).toHaveAttribute('data-letter', '');
  await expect(cell(page, lastCell)).toHaveAttribute('aria-current', 'true');
  await expect(text).toHaveText(first.clue);
  await key(page, first.answer.at(-1)!).click(); // right letter: the word is finished again
  await expect(text).not.toHaveText(first.clue);

  // correcting two letters in a row inside the finished word: the cursor stays in it
  await page.getByTestId('open-clues').click();
  await page.getByTestId('clue-row-0').click();
  await cell(page, first.start + 1).click();
  await key(page, wrong(first.answer[1]!)).click();
  await expect(text).toHaveText(first.clue);
  await expect(cell(page, first.start + 2)).toHaveAttribute('aria-current', 'true');
  await key(page, wrong(first.answer[2]!)).click();
  await expect(text).toHaveText(first.clue);
  await expect(cell(page, first.start + 1)).toHaveAttribute('data-letter', wrong(first.answer[1]!));
  await expect(cell(page, first.start + 2)).toHaveAttribute('data-letter', wrong(first.answer[2]!));
});

test('on a 360x640 phone the cells stay close to the tap size and the clue numbers readable', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await createProfile(page, uniqueName('Sml'));
  await page.goto(URL);
  const p = await puzzleFor(SEED);
  const i = white(p).find((c) => p.entries.some((e) => e.start === c))!;
  const box = (await cell(page, i).boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(43.5);
  expect(box.height).toBeGreaterThanOrEqual(43.5);
  const num = await cell(page, i).locator('.num').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(num).toBeGreaterThanOrEqual(10);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
