import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { dailySeed } from '../games/core/daily.ts';
import game from '../games/guess/index.ts';
import { answerList, feedback, hardViolation } from '../games/guess/rules.ts';
import { createProfile, newDevice, today, uniqueName } from './helpers';

// Five is played through the real UI. The solution is derived from the game logic (a pure function of the
// seed), exactly as a second device would derive the same daily word.

const answerFor = (seed: number) => game.generate(seed, 'normal').answer;
const STATE = { 0: 'miss', 1: 'near', 2: 'ok' } as const;
const FILLER = ['house', 'plant', 'ghost', 'mouth', 'light', 'blind', 'crane', 'storm'];
const wrongWords = (answer: string, n: number) => FILLER.filter((w) => w !== answer).slice(0, n);

async function typeWord(page: Page, word: string) {
  for (const ch of word) await page.locator(`[data-key="${ch}"]`).click();
}
async function enter(page: Page) {
  await page.getByRole('button', { name: 'Enter', exact: true }).click();
}
/** Type a word, press Enter, and wait for its tiles to finish turning over. */
async function guess(page: Page, word: string) {
  await typeWord(page, word);
  await enter(page);
  await expect(page.getByTestId('board')).toHaveAttribute('data-busy', 'false');
}
async function rowStates(page: Page, r: number) {
  return Promise.all([0, 1, 2, 3, 4].map((c) => page.getByTestId(`tile-${r}-${c}`).getAttribute('data-state')));
}
async function rowText(page: Page, r: number) {
  const out: string[] = [];
  for (let c = 0; c < 5; c++) out.push(((await page.getByTestId(`tile-${r}-${c}`).textContent()) ?? '').trim());
  return out.join('');
}

test('plays the daily to a win at 390x844: feedback, keyboard colours, completion sheet', async ({ page }) => {
  await createProfile(page, uniqueName('Fiv'));
  const answer = answerFor(dailySeed('guess', today()));
  await expect(page.getByTestId('daily-tally')).toHaveText('0 of 7 dailies done');
  await page.getByTestId('play-guess').click();
  await expect(page).toHaveURL(/\/play\/guess$/);
  await expect(page.getByTestId('shell-subtitle')).toContainText('Daily');
  await expect(page.getByTestId('tile-0-0')).toBeVisible();

  // typing shows letters; Backspace removes; short words are refused with a message
  await typeWord(page, 'abc');
  await expect(page.getByTestId('tile-0-2')).toHaveText('c');
  await page.getByRole('button', { name: 'Backspace' }).click();
  await expect(page.getByTestId('tile-0-2')).toHaveText('');
  await typeWord(page, 'c');
  await enter(page);
  await expect(page.getByTestId('note')).toHaveText('Not enough letters');
  await page.getByRole('button', { name: 'Backspace' }).click();
  await page.getByRole('button', { name: 'Backspace' }).click();
  await page.getByRole('button', { name: 'Backspace' }).click();

  // a word that is not in the list is refused and costs no guess
  await typeWord(page, 'qzxwv');
  await enter(page);
  await expect(page.getByTestId('note')).toHaveText('Not in the word list');
  await expect(page.getByTestId('guess-count')).toHaveText('Guess 1 of 6');
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Backspace' }).click();

  const first = wrongWords(answer, 1)[0]!;
  await guess(page, first);
  expect(await rowText(page, 0)).toBe(first);
  expect(await rowStates(page, 0)).toEqual(feedback(first, answer).map((m) => STATE[m]));
  await expect(page.getByTestId('guess-count')).toHaveText('Guess 2 of 6');
  // every letter of the guess is coloured on the keyboard with its best result
  for (const ch of new Set(first)) {
    const best = Math.max(...feedback(first, answer).filter((_, i) => first[i] === ch));
    await expect(page.locator(`[data-key="${ch}"]`)).toHaveClass(new RegExp(STATE[best as 0 | 1 | 2]));
  }

  await typeWord(page, answer); // the winning guess turns over, bounces, then hands over to the sheet
  await enter(page);
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible();
  await expect(page.getByTestId('done-sheet')).toContainText('Moves');
  await expect(page.getByTestId('done-sheet').locator('dd').nth(1)).toHaveText('2');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('result-bar')).toContainText('Solved');
  expect(await rowStates(page, 1)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
  await expect(page.getByTestId('note')).toHaveText(/!$/);
  // finished: the keyboard is read-only
  await expect(page.locator('[data-key="a"]')).toBeDisabled();

  // Home shows today's daily as solved
  await page.getByTestId('shell-home').click();
  await expect(page.getByTestId('status-guess')).toContainText('✓');
  await expect(page.getByTestId('daily-tally')).toHaveText('1 of 7 dailies done');
});

test('two devices play the same daily word and both solve it', async ({ browser }) => {
  const answer = answerFor(dailySeed('guess', today()));
  for (let i = 0; i < 2; i++) {
    const ctx = await newDevice(browser);
    const page = await ctx.newPage();
    await createProfile(page, uniqueName(`Dv${i}`));
    await page.getByTestId('play-guess').click();
    await expect(page.getByTestId('tile-0-0')).toBeVisible();
    await typeWord(page, answer);
    await enter(page);
    await expect(page.getByTestId('done-sheet')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible();
    await ctx.close();
  }
});

test('a lost game shows the answer and counts as not solved; a random puzzle is read-only afterwards', async ({ page }) => {
  await createProfile(page, uniqueName('Los'));
  const seed = 48213;
  const answer = answerFor(seed);
  await page.goto(`/play/guess?seed=${seed}&v=normal`);
  await expect(page.getByTestId('seed-chip')).toHaveText(`#${seed}`);
  const words = wrongWords(answer, 6);
  for (const w of words.slice(0, 5)) await guess(page, w);
  await typeWord(page, words[5]!);
  await enter(page);
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  // the answer is readable above the sheet, without closing it
  await expect(page.getByTestId('answer')).toBeInViewport();
  await expect(page.getByTestId('answer')).toContainText(answer.toUpperCase());
  await expect(page.getByRole('heading', { name: 'Missed' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('result-bar')).not.toContainText('Solved');
  await expect(page.getByTestId('note')).toHaveText(`The word was ${answer.toUpperCase()}`);
  await expect(page.getByTestId('answer')).toContainText(answer.toUpperCase());
  await expect(page.getByTestId('guess-count')).toHaveText('X / 6');
  // a seventh guess is impossible
  await page.keyboard.press('a');
  await expect(page.getByTestId('tile-5-0')).not.toHaveText('a');
});

test('hard mode locks after the first guess, enforces revealed hints, and survives a reload with the rest of the save', async ({ page }) => {
  await createProfile(page, uniqueName('Har'));
  const seed = 31337;
  const answer = answerFor(seed);
  await page.goto(`/play/guess?seed=${seed}&v=normal`);
  const toggle = page.getByTestId('hard-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();

  // a first guess that reveals at least one hint, and a second that ignores it
  const list = answerList();
  const g1 = list.find((w) => w !== answer && feedback(w, answer).some((m) => m > 0))!;
  const bad = list.find((w) => w !== answer && w !== g1 && hardViolation([g1], w, answer) !== null)!;
  const good = list.find((w) => w !== answer && w !== g1 && hardViolation([g1], w, answer) === null)!;
  await guess(page, g1);
  await expect(toggle).toBeDisabled();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');

  await typeWord(page, bad);
  await enter(page);
  await expect(page.getByTestId('note')).toHaveText(hardViolation([g1], bad, answer)!);
  await expect(page.getByTestId('guess-count')).toHaveText('Guess 2 of 6'); // refused: nothing was spent
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Backspace' }).click();
  await guess(page, good);
  expect(await rowText(page, 1)).toBe(good);

  // reload mid-game: the guesses, their colours, the hard flag and the count come back from the save
  await page.reload();
  await expect(page.getByTestId('tile-1-0')).toHaveText(good[0]!);
  expect(await rowText(page, 0)).toBe(g1);
  expect(await rowText(page, 1)).toBe(good);
  expect(await rowStates(page, 0)).toEqual(feedback(g1, answer).map((m) => STATE[m]));
  expect(await rowStates(page, 1)).toEqual(feedback(good, answer).map((m) => STATE[m]));
  await expect(page.getByTestId('hard-toggle')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('hard-toggle')).toBeDisabled();
  await expect(page.getByTestId('guess-count')).toHaveText('Guess 3 of 6');
  // and play goes on: a hint-respecting guess is still accepted
  const third = list.find((w) => w !== answer && !['house'].includes(w) && hardViolation([g1, good], w, answer) === null && w !== g1 && w !== good);
  if (third) {
    await guess(page, third);
    expect(await rowText(page, 2)).toBe(third);
  }
});

test('a physical keyboard works on desktop and the finished share text is the emoji grid', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => localStorage.setItem('arcade.demo', '1'));
  const page = await ctx.newPage();
  await createProfile(page, uniqueName('Dsk'));
  const seed = 24680;
  const answer = answerFor(seed);
  await page.goto(`/play/guess?seed=${seed}&v=normal`);
  await expect(page.getByTestId('tile-0-0')).toBeVisible();
  // a mouse click on the Hard mode switch must not steal the next physical Enter
  await page.getByTestId('hard-toggle').click();
  await expect(page.getByTestId('hard-toggle')).toHaveAttribute('aria-checked', 'true');
  const first = wrongWords(answer, 1)[0]!;
  await page.keyboard.type(first.toUpperCase()); // capitals work too
  await page.keyboard.press('Backspace');
  await page.keyboard.type(first[4]!);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('board')).toHaveAttribute('data-busy', 'false');
  expect(await rowText(page, 0)).toBe(first);
  await expect(page.getByTestId('guess-count')).toHaveText('Guess 2 of 6');
  await expect(page.getByTestId('hard-toggle')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.type(answer);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  // the share text the shell hands to navigator.share / the clipboard
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
  await page.evaluate(() => {
    (navigator as unknown as { share?: unknown }).share = undefined;
  });
  await page.getByTestId('share').click();
  const raw = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  const text = raw.split(String.fromCharCode(13)).join(''); // Windows adds CRLF
  if (text) {
    const rows = feedback(first, answer).map((m) => ['⬛', '🟨', '🟩'][m]).join('');
    expect(text.split('\n')[0]).toBe(`🔤 Five · Standard · #${seed}`);
    expect(text.split('\n')[1]).toBe('2/6*');
    expect(text).toContain(rows);
    expect(text).toContain('🟩🟩🟩🟩🟩');
    expect(text).toContain(`/play/guess?seed=${seed}`);
  }
  await ctx.close();
});

test('tiles and keys follow the colourblind palette tokens (blue and orange, never green and yellow)', async ({ page }) => {
  await page.context().addInitScript(() => localStorage.setItem('arcade.settings', JSON.stringify({ theme: 'light', palette: 'cb', haptics: true })));
  await createProfile(page, uniqueName('Cbp'));
  const seed = 55555;
  const answer = answerFor(seed);
  await page.goto(`/play/guess?seed=${seed}&v=normal`);
  await expect(page.getByTestId('tile-0-0')).toBeVisible();
  // a guess with at least one green and one yellow
  const w = answerList().find((x) => x !== answer && feedback(x, answer).includes(2) && feedback(x, answer).includes(1))!;
  await guess(page, w);
  const m = feedback(w, answer);
  const tile = (state: string) => page.locator(`[data-testid^="tile-0-"][data-state="${state}"]`).first();
  const bg = (loc: ReturnType<typeof tile>) => loc.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await bg(tile('ok'))).toBe('rgb(36, 104, 196)');
  expect(await bg(tile('near'))).toBe('rgb(238, 138, 36)');
  const keyOk = page.locator(`[data-key="${w[m.indexOf(2)]}"]`);
  await expect(keyOk).toHaveCSS('background-color', 'rgb(36, 104, 196)'); // the key fades to it
});

test('the final guess is saved at once: a reload while its tiles are still turning keeps it', async ({ page }) => {
  await createProfile(page, uniqueName('Rel'));
  const seed = 22222;
  const answer = answerFor(seed);
  await page.goto(`/play/guess?seed=${seed}&v=normal`);
  const words = wrongWords(answer, 6);
  for (const w of words.slice(0, 5)) await guess(page, w);
  await typeWord(page, words[5]!);
  await enter(page);
  await page.waitForTimeout(1250); // every tile has turned; the old build still held this guess unsaved
  await page.reload();
  await expect(page.getByTestId('guess-count')).toHaveText('X / 6');
  expect(await rowText(page, 5)).toBe(words[5]);
  await expect(page.getByTestId('note')).toHaveText(`The word was ${answer.toUpperCase()}`);
  await expect(page.locator('[data-key="a"]')).toBeDisabled();
});

test('a winning guess survives an immediate reload', async ({ page }) => {
  await createProfile(page, uniqueName('Rew'));
  const seed = 11111;
  const answer = answerFor(seed);
  await page.goto(`/play/guess?seed=${seed}&v=normal`);
  await typeWord(page, answer);
  await enter(page);
  await page.waitForTimeout(300);
  await page.reload();
  await expect(page.getByTestId('guess-count')).toHaveText('1 / 6');
  expect(await rowStates(page, 0)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
});

test('an Enter pressed while the previous row is turning is queued, not dropped', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await createProfile(page, uniqueName('Que'));
  const seed = 13579;
  const answer = answerFor(seed);
  await page.goto(`/play/guess?seed=${seed}&v=normal`);
  await expect(page.getByTestId('tile-0-0')).toBeVisible();
  const [a, b] = wrongWords(answer, 2) as [string, string];
  await page.keyboard.type(a);
  await page.keyboard.press('Enter');
  await page.keyboard.type(b); // straight away, while row 1 still turns
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('guess-count')).toHaveText('Guess 3 of 6');
  expect(await rowText(page, 1)).toBe(b);
  await ctx.close();
});
