import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createProfile, uniqueName } from './helpers';
import ws from '../games/wordsearch/index.ts';
import type { WsPuzzle } from '../games/wordsearch/index.ts';

const noScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true);
/** Page coordinates of the centre of a cell, whatever the zoom. */
const at = (page: Page, i: number, n: number) =>
  page.getByTestId('ws-grid').evaluate(
    (el, [cell, size]) => {
      const svg = el as unknown as SVGSVGElement;
      const p = new DOMPoint((cell! % size!) + 0.5, Math.floor(cell! / size!) + 0.5).matrixTransform(svg.getScreenCTM()!);
      return { x: p.x, y: p.y };
    },
    [i, n],
  );
const zoomOf = async (page: Page) => Number(await page.getByTestId('ws-grid').getAttribute('data-zoom'));

for (const [name, viewport] of [
  ['a phone', { width: 390, height: 844 }],
  ['a small phone', { width: 360, height: 640 }],
] as const) {
  test.describe(`on ${name}`, () => {
    test.use({ viewport });

    test('Random asks how hard, starts at the daily level, and remembers the answer for each player', async ({ page }) => {
      await createProfile(page, uniqueName('Ch'));
      await page.getByTestId('random-wordsearch').click();
      await expect(page.getByTestId('challenge-level')).toHaveText('Hard');
      const sheet = page.getByTestId('challenge-sheet');
      await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      // slide with a finger or a mouse: the far right is the top level
      const s = (await page.getByTestId('challenge-slider').boundingBox())!;
      expect(s.height).toBeGreaterThanOrEqual(44);
      await page.mouse.click(s.x + s.width - 6, s.y + s.height / 2);
      await expect(page.getByTestId('challenge-level')).toHaveText('Fiendish');
      const box = (await sheet.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
      expect(await sheet.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
      await noScroll(page);
      await page.getByTestId('challenge-play').click();
      await expect(page).toHaveURL(/\/play\/wordsearch\?seed=\d{5}&v=giant$/);
      await expect(page.getByTestId('ws')).toHaveAttribute('data-size', '20');
      await noScroll(page);
      await page.getByTestId('shell-home').click();
      await page.getByTestId('random-wordsearch').click();
      await expect(page.getByTestId('challenge-level')).toHaveText('Fiendish');
      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);
      await expect(page).toHaveURL(/\/$/);
      // another game keeps its own level
      await page.getByTestId('random-spider').click();
      await expect(page.getByTestId('challenge-level')).toHaveText('1 suit');
    });

    test('the biggest word search fits, every word is readable or a scroll away, and it zooms', async ({ page }) => {
      // a puzzle with a short word near the middle: pinching around it leaves all of it in the window
      const mid = (w: { start: number; end: number }) => ({ c: ((w.start % 20) + (w.end % 20)) / 2 + 0.5, r: (Math.floor(w.start / 20) + Math.floor(w.end / 20)) / 2 + 0.5 });
      const central = (q: WsPuzzle) => q.words.find((x) => x.word.length <= 6 && [mid(x).c, mid(x).r].every((v) => v >= 7 && v <= 13));
      let seed = 48213;
      while (!central(ws.generate(seed, 'giant'))) seed++;
      const p: WsPuzzle = ws.generate(seed, 'giant');
      const w = central(p)!;
      await createProfile(page, uniqueName('Cz'));
      await page.goto(`/play/wordsearch?seed=${seed}&v=giant`);
      await expect(page.getByTestId('ws-grid')).toBeVisible();
      await noScroll(page);
      const grid = (await page.getByTestId('ws-grid').boundingBox())!;
      expect(grid.width).toBeGreaterThanOrEqual(viewport.height > 700 ? viewport.width - 50 : 270);
      const words = (await page.getByTestId('ws-words').boundingBox())!;
      const hint = (await page.getByTestId('ws-hint').boundingBox())!;
      expect(words.y).toBeGreaterThanOrEqual(grid.y + grid.height);
      expect(words.y + words.height).toBeLessThanOrEqual(hint.y);
      expect(hint.y + hint.height).toBeLessThanOrEqual(viewport.height);
      expect(hint.x + hint.width).toBeLessThanOrEqual(viewport.width);
      for (const id of ['ws-zoom-in', 'ws-zoom-out']) expect((await page.getByTestId(id).boundingBox())!.width).toBeGreaterThanOrEqual(44);
      const last = page.getByTestId(`ws-word-${p.words.at(-1)!.word}`);
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport();

      // a pinch: two fingers apart, then both up. It must not pick letters.
      const cdp = await page.context().newCDPSession(page);
      const cx = grid.x + (grid.width * mid(w).c) / 20;
      const cy = grid.y + (grid.height * mid(w).r) / 20;
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', d: number, n = 2) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }].slice(0, n) });
      await touch('touchStart', 40, 1);
      await touch('touchStart', 40);
      await touch('touchMove', 60);
      await touch('touchMove', 90);
      await touch('touchEnd', 90, 0);
      await expect.poll(() => zoomOf(page)).toBeGreaterThan(1.8);
      await expect(page.getByTestId('ws-bubble')).toHaveCount(0);

      // zoomed in, a tap on the first and last letter still finds the word
      for (const c of [w.start, w.end]) {
        const q = await at(page, c, 20);
        await page.touchscreen.tap(q.x, q.y);
      }
      await expect(page.getByTestId(`ws-word-${w.word}`)).toHaveAttribute('data-found', 'true');

      // the buttons go back out, and all the way out shows the whole grid
      while ((await zoomOf(page)) > 1) await page.getByTestId('ws-zoom-out').click();
      await expect(page.getByTestId('ws-grid')).toHaveAttribute('viewBox', '0 0 20 20');
      await expect(page.getByTestId('ws-zoom-out')).toBeDisabled();
      // a hint brings its letter into view when zoomed in
      for (let i = 0; i < 3; i++) if (await page.getByTestId('ws-zoom-in').isEnabled()) await page.getByTestId('ws-zoom-in').click();
      await page.getByTestId('ws-hint').click();
      const ring = (await page.getByTestId('ws-hint-ring').boundingBox())!;
      expect(ring.x).toBeGreaterThan(grid.x - 12);
      expect(ring.x + ring.width).toBeLessThan(grid.x + grid.width + 12);
      expect(ring.y).toBeGreaterThan(grid.y - 12);
      expect(ring.y + ring.height).toBeLessThan(grid.y + grid.height + 12);
    });

    test('a word dragged past the edge of a zoomed grid brings the rest into view', async ({ page }) => {
      const p: WsPuzzle = ws.generate(48213, 'giant');
      await createProfile(page, uniqueName('Cd'));
      await page.goto('/play/wordsearch?seed=48213&v=giant');
      await expect(page.getByTestId('ws-grid')).toBeVisible();
      for (let i = 0; i < 3; i++) if (await page.getByTestId('ws-zoom-in').isEnabled()) await page.getByTestId('ws-zoom-in').click();
      expect(await zoomOf(page)).toBe(3);
      const before = await page.getByTestId('ws-grid').getAttribute('viewBox');
      const g = (await page.getByTestId('ws-grid').boundingBox())!;
      await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
      await page.mouse.down();
      await page.mouse.move(g.x + g.width - 4, g.y + g.height / 2, { steps: 4 });
      await expect.poll(async () => (await page.getByTestId('ws-bubble').textContent())!.length).toBeGreaterThan(6);
      await page.mouse.up();
      expect(await page.getByTestId('ws-grid').getAttribute('viewBox')).not.toBe(before);
      expect(p.size).toBe(20);
    });

    for (const [v, n] of [['midi', 7], ['maxi', 9]] as const) {
      test(`the ${n} by ${n} crossword fits and plays to the end`, async ({ page }) => {
        const spec = '../games/crossword/index.ts';
        const logic = (await import(spec)).default as { generate(seed: number, variant: string): { solution: string } };
        const sol = logic.generate(48213, v).solution;
        await createProfile(page, uniqueName('Cc'));
        await page.goto(`/play/crossword?seed=48213&v=${v}`);
        await expect(page.getByTestId('crossword')).toHaveAttribute('data-size', String(n));
        await noScroll(page);
        const white = [...sol].flatMap((c, i) => (c === '#' ? [] : [i]));
        const box = (await page.getByTestId(`cell-${white[0]}`).boundingBox())!;
        // a phone's width shared by n cells, and never less than a fingertip on a short one
        expect(box.width).toBeGreaterThanOrEqual(viewport.height > 700 ? (n === 7 ? 46 : 36) : n === 7 ? 32 : 25);
        const grid = (await page.getByTestId('board-grid').boundingBox())!;
        expect(grid.x + grid.width).toBeLessThanOrEqual(viewport.width);
        for (const i of white) {
          await page.getByTestId(`cell-${i}`).click();
          await page.keyboard.press(sol[i]!);
        }
        await expect(page.getByTestId('done-sheet')).toBeVisible();
      });
    }

    test('Guess at the top level: five rows, and hard mode stays on', async ({ page }) => {
      await createProfile(page, uniqueName('Cg'));
      await page.goto('/play/guess?seed=48213&v=expert');
      await expect(page.getByTestId('guess-count')).toHaveText('Guess 1 of 5');
      await expect(page.getByTestId('hard-toggle')).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId('hard-toggle')).toBeDisabled();
      await noScroll(page);
    });

    test('Klondike without a safety net has no Undo and no Hint', async ({ page }) => {
      await createProfile(page, uniqueName('Ck'));
      await page.goto('/play/klondike?seed=48213&v=strict3');
      await expect(page.getByTestId('kl-board')).toBeVisible();
      await expect(page.getByTestId('kl-undo')).toHaveCount(0);
      await expect(page.getByTestId('kl-hint')).toHaveCount(0);
      await page.goto('/play/klondike?seed=48213&v=draw3');
      await expect(page.getByTestId('kl-undo')).toBeVisible();
    });
  });
}

test('the slider works from the keyboard, and a daily offers it for the next random puzzle', async ({ page }) => {
  await createProfile(page, uniqueName('Cs'));
  await page.goto('/play/sudoku');
  await expect(page.getByTestId('level-chip')).toHaveCount(0); // the daily is the same for everyone
  await page.getByTestId('shell-info').click();
  await page.getByTestId('change-level').click();
  await page.getByTestId('challenge-slider').focus();
  await page.keyboard.press('End');
  await expect(page.getByTestId('challenge-slider')).toHaveAttribute('aria-valuetext', (await page.getByTestId('challenge-level').textContent())!);
  await page.getByTestId('challenge-play').click();
  await expect(page).toHaveURL(/\/play\/sudoku\?seed=\d{5}&v=/);
  await expect(page).not.toHaveURL(/v=medium/);
});
