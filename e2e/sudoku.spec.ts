import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import { generatePuzzle } from '../games/sudoku/generate.ts';
import { createProfile, uniqueName } from './helpers';

// Everything here goes through the UI: tapping cells and the number pad. The expected digits come from the
// game logic (generatePuzzle), the same function the app runs for this seed and variant.

const SEED = 31415;
const url = (variant = 'easy', seed = SEED) => `/play/sudoku?seed=${seed}&v=${variant}`;
const pad = (page: Page) => page.getByRole('group', { name: 'Number pad' });
const cell = (page: Page, i: number) => page.getByTestId(`cell-${i}`);
const notesBtn = (page: Page) => page.getByTestId('sudoku-notes');
const status = (page: Page) => page.getByTestId('sudoku-status');
const TOOLS = ['sudoku-undo', 'sudoku-notes', 'sudoku-hint', 'sudoku-mistakes'];
const sol = (p: { solution: string }, i: number) => Number(p.solution[i]);
const emptyCells = (p: { givens: string }) => [...p.givens].flatMap((c, i) => (c === '0' ? [i] : []));

async function tapDigit(page: Page, d: number) {
  await pad(page).getByRole('button', { name: String(d), exact: true }).click();
}
async function fill(page: Page, i: number, d: number) {
  await cell(page, i).click();
  await tapDigit(page, d);
}
async function open(page: Page, variant = 'easy', seed = SEED) {
  await createProfile(page, uniqueName('Su'));
  await page.goto(url(variant, seed));
  await expect(cell(page, 0)).toBeVisible();
}
async function noOverflow(page: Page) {
  const { width, height } = page.viewportSize()!;
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight }));
  expect(m.sw).toBeLessThanOrEqual(width);
  expect(m.sh).toBeLessThanOrEqual(height);
}

test('plays a puzzle to the end through the UI and sees the completion sheet', async ({ page }) => {
  const p = generatePuzzle(SEED, 'easy');
  const empties = emptyCells(p);
  await open(page, 'easy');

  // the grid, tools and pad all sit on one screen at 390x844, pad low and grid high
  await noOverflow(page);
  const grid = (await page.getByTestId('board-grid').boundingBox())!;
  const padBox = (await page.getByTestId('numpad').boundingBox())!;
  expect(grid.y).toBeLessThan(padBox.y);
  expect(grid.width).toBeGreaterThan(340);
  expect(padBox.y + padBox.height).toBeLessThanOrEqual(844);
  for (const id of TOOLS) expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // givens are drawn and cannot be overwritten
  const given = [...p.givens].findIndex((c) => c !== '0');
  await expect(cell(page, given)).toHaveAttribute('data-digit', p.givens[given]!);
  await cell(page, given).click();
  await tapDigit(page, (sol(p, given) % 9) + 1);
  await expect(cell(page, given)).toHaveAttribute('data-digit', p.givens[given]!);

  // selecting a cell highlights its peers and equal digits
  await cell(page, empties[0]!).click();
  await expect(cell(page, empties[0]!)).toHaveClass(/sel/);
  const peer = (empties[0]! + 1) % 9 === 0 ? empties[0]! - 1 : empties[0]! + 1;
  await expect(cell(page, peer)).toHaveClass(/peer/);
  await cell(page, given).click();
  const same = [...p.givens].findIndex((c, i) => c === p.givens[given] && i !== given);
  if (same >= 0) await expect(cell(page, same)).toHaveClass(/same/);

  // notes: pencil marks go in the cell, not the grid, and tapping the same mark removes it
  const first = empties[0]!;
  await cell(page, first).click();
  await notesBtn(page).click();
  await tapDigit(page, 3);
  await tapDigit(page, 5);
  await expect(cell(page, first)).toHaveAttribute('aria-label', /notes 3 5/);
  await expect(cell(page, first)).not.toHaveAttribute('data-digit', /.*/);
  await tapDigit(page, 3);
  await expect(cell(page, first)).toHaveAttribute('aria-label', /notes 5$/);
  await notesBtn(page).click();

  // show mistakes: a wrong digit turns red, counts against the hints, and undo takes it back
  await page.getByTestId('sudoku-mistakes').click();
  await expect(page.getByTestId('sudoku-mistakes')).toHaveAttribute('aria-pressed', 'true');
  await fill(page, first, (sol(p, first) % 9) + 1);
  await expect(cell(page, first)).toHaveClass(/wrong/);
  await page.getByTestId('sudoku-undo').click();
  await expect(cell(page, first)).not.toHaveAttribute('data-digit', /.*/);
  await expect(cell(page, first)).not.toHaveClass(/wrong/);
  await fill(page, first, (sol(p, first) % 9) + 1);
  await tapDigit(page, sol(p, first)); // overwrite with the right one
  await expect(cell(page, first)).toHaveAttribute('data-digit', String(sol(p, first)));
  await page.getByTestId('sudoku-mistakes').click(); // off again

  // a hint fills the selected cell with its right digit
  const second = empties[1]!;
  await cell(page, second).click();
  await page.getByTestId('sudoku-hint').click();
  await expect(cell(page, second)).toHaveAttribute('data-digit', String(sol(p, second)));

  // finish everything else; a fully placed digit greys out on the pad
  const rest = empties.slice(2);
  for (const i of rest) await fill(page, i, sol(p, i));
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  await expect(page.getByTestId('done-time')).toBeVisible();
  // moves = digits the player placed (4 + the rest... first: wrong, undone, wrong again, right), hints = 1 hint + 2 mistakes
  await expect(page.getByTestId('done-sheet')).toContainText(/Hints\s*3/);
  await expect(page.getByTestId('done-sheet')).toContainText(/Moves\s*\d+/);
  await expect(pad(page).getByRole('button', { name: '1', exact: true })).toBeDisabled();
});

test('a started game survives a reload: digits, notes, the mistakes switch and undo', async ({ page }) => {
  const p = generatePuzzle(SEED, 'easy');
  const [a, b, c] = emptyCells(p) as [number, number, number];
  await open(page, 'easy');

  await page.getByTestId('sudoku-mistakes').click();
  await fill(page, a, sol(p, a));
  await cell(page, b).click();
  await notesBtn(page).click();
  await tapDigit(page, 2);
  await tapDigit(page, 7);
  await notesBtn(page).click();
  await fill(page, c, (sol(p, c) % 9) + 1);
  await expect(cell(page, c)).toHaveClass(/wrong/);
  await page.waitForTimeout(500); // the save is written on every move; give it a beat before the reload

  await page.reload();
  await expect(cell(page, 0)).toBeVisible();
  await expect(cell(page, a)).toHaveAttribute('data-digit', String(sol(p, a)));
  await expect(cell(page, b)).toHaveAttribute('aria-label', /notes 2 7/);
  await expect(cell(page, c)).toHaveClass(/wrong/);
  await expect(page.getByTestId('sudoku-mistakes')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('sudoku-undo')).toBeEnabled();

  // undo still reaches back through the restored history
  await page.getByTestId('sudoku-undo').click();
  await expect(cell(page, c)).not.toHaveAttribute('data-digit', /.*/);
  await page.getByTestId('sudoku-undo').click();
  await expect(cell(page, b)).toHaveAttribute('aria-label', /notes 2$/);
});

test('desktop: mouse and physical keyboard play, arrows move, N toggles notes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const p = generatePuzzle(SEED, 'easy');
  const first = emptyCells(p)[0]!;
  await open(page, 'easy');
  await noOverflow(page);

  // the first empty cell starts selected, so typing works straight away
  await expect(cell(page, first)).toHaveClass(/sel/);
  await page.keyboard.press(String(sol(p, first)));
  await expect(cell(page, first)).toHaveAttribute('data-digit', String(sol(p, first)));
  await page.keyboard.press('Backspace');
  await expect(cell(page, first)).not.toHaveAttribute('data-digit', /.*/);

  await page.keyboard.press('n');
  await expect(notesBtn(page)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('4');
  await expect(cell(page, first)).toHaveAttribute('aria-label', /notes 4/);
  await page.keyboard.press('n');

  // arrows move the selection and stop at the edge
  await cell(page, 0).click();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await expect(cell(page, 0)).toHaveClass(/sel/);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect(cell(page, 10)).toHaveClass(/sel/);

  // undo from the keyboard
  await page.keyboard.press('z');
  await page.keyboard.press('z');
  await expect(cell(page, first)).not.toHaveAttribute('aria-label', /notes/);
});

for (const [w, h] of [[360, 640], [430, 932]] as const) {
  test(`fits ${w}x${h}: grid, tools and pad on one screen, tap targets 44px`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await open(page, 'medium', 27182);
    await noOverflow(page);
    const grid = (await page.getByTestId('board-grid').boundingBox())!;
    // the Notes toggle sits in the tools row, so even a short screen leaves the grid nearly the full width: cells stay near 37 px
    expect(grid.width).toBeGreaterThanOrEqual(Math.min(w - 30, 330));
    expect(grid.x).toBeGreaterThanOrEqual(0);
    expect(grid.x + grid.width).toBeLessThanOrEqual(w);
    const padBox = (await page.getByTestId('numpad').boundingBox())!;
    expect(padBox.y + padBox.height).toBeLessThanOrEqual(h);
    expect(grid.y + grid.height).toBeLessThanOrEqual(padBox.y);
    for (const id of TOOLS) expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const keys = pad(page).getByRole('button');
    for (let k = 0; k < (await keys.count()); k++) expect((await keys.nth(k).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
}

test('the daily opens from Home and every variant generates', async ({ page }) => {
  await createProfile(page, uniqueName('Sd'));
  await page.getByTestId('play-sudoku').click();
  await expect(page.getByTestId('shell-subtitle')).toContainText('Daily');
  await expect(cell(page, 0)).toBeVisible();
  for (const v of ['easy', 'medium', 'hard', 'expert']) {
    await page.goto(url(v, 12345));
    await expect(cell(page, 80)).toBeVisible();
    const p = generatePuzzle(12345, v);
    const filled = [...p.givens].filter((c) => c !== '0').length;
    await expect(page.locator('[data-testid^="cell-"][data-digit]')).toHaveCount(filled);
  }
});

test('the "to go" count does not check entries: a wrong digit leaves it unchanged', async ({ page }) => {
  const p = generatePuzzle(SEED, 'easy');
  const [a] = emptyCells(p) as [number];
  await open(page, 'easy');
  const empties = emptyCells(p).length;
  await expect(status(page)).toContainText(`${empties} to go`);
  await fill(page, a, (sol(p, a) % 9) + 1); // wrong, Mistakes off
  await expect(status(page)).toContainText(`${empties - 1} to go`);
  await fill(page, a, sol(p, a)); // overwriting with the right one changes nothing about the count
  await expect(status(page)).toContainText(`${empties - 1} to go`);
});

for (const [w, h] of [[360, 640], [390, 844]] as const) {
  test(`a full board with one wrong digit says so at ${w}x${h}, and the red duplicate shows with Mistakes off`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    const p = generatePuzzle(27182, 'medium');
    const empties = emptyCells(p);
    const bad = empties[0]!;
    // a digit that repeats in the cell's row: a plain rule break
    const rowMate = [...p.givens].findIndex((c, i) => c !== '0' && Math.floor(i / 9) === Math.floor(bad / 9));
    const wrong = Number(p.givens[rowMate]);
    await open(page, 'medium', 27182);
    for (const i of empties) {
      await cell(page, i).click();
      await page.keyboard.press(String(i === bad ? wrong : sol(p, i)));
    }
    await expect(status(page)).toBeVisible();
    await expect(status(page)).toContainText('Full board, but not right');
    await expect(page.getByTestId('done-sheet')).toBeHidden();
    await expect(cell(page, bad)).toHaveClass(/clash/);
    await expect(cell(page, bad)).not.toHaveClass(/wrong/); // Mistakes is still off
    expect((await status(page).boundingBox())!.height).toBeLessThan(30); // one line, so the grid barely shrinks
    await noOverflow(page);
    await page.getByTestId('sudoku-mistakes').click();
    await expect(cell(page, bad)).toHaveClass(/wrong/);
    await page.getByTestId('sudoku-mistakes').click();
    await fill(page, bad, sol(p, bad));
    await expect(page.getByTestId('done-sheet')).toBeVisible();
  });
}

test('undo selects the cell it restored', async ({ page }) => {
  const p = generatePuzzle(SEED, 'easy');
  const [a, b] = emptyCells(p) as [number, number];
  await open(page, 'easy');
  await fill(page, a, sol(p, a));
  await cell(page, b).click();
  await expect(cell(page, b)).toHaveClass(/sel/);
  await page.getByTestId('sudoku-undo').click();
  await expect(cell(page, a)).toHaveClass(/sel/);
  await expect(cell(page, a)).not.toHaveAttribute('data-digit', /.*/);
});

test('desktop: Enter or Space after a mouse click on the pad does not press that key again', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const p = generatePuzzle(SEED, 'easy');
  const [a, b] = emptyCells(p) as [number, number];
  await open(page, 'easy');
  await cell(page, a).click();
  await tapDigit(page, sol(p, a)); // mouse click: focus would stay on this pad button
  await cell(page, b).click();
  await page.keyboard.press('Enter');
  await page.keyboard.press(' ');
  await expect(cell(page, b)).not.toHaveAttribute('data-digit', /.*/);
  await page.getByTestId('sudoku-hint').click();
  await expect(page.getByTestId('sudoku-hint')).not.toBeFocused();
  await page.keyboard.press(' ');
  await expect(status(page)).toContainText('1 hint');
  await expect(status(page)).not.toContainText('2 hints');
});
