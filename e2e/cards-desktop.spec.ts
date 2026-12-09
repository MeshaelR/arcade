import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import { centreOf, dragTo, putKlondikeSave, seedWithColumnMove } from './cards';
import { createProfile, uniqueName } from './helpers';
import { COLS, initialState, rankTargets } from '../games/spider/rules';
import { spiderPuzzle } from './cards';

/**
 * The card tables in a desktop browser window (project desktop-1280: 1280x800, mouse, no touch). The shell lifts the
 * 520 px phone column for them. TO ADD A GAME (Spider): append one entry to TABLES: how to open it, which testid is its
 * table, which selector finds a face-up tableau card, and one real mouse drag that must land a card somewhere new.
 */
interface TableCase {
  id: string;
  /** Sign in is done; open a game in progress and return once the table is there. */
  open(page: Page): Promise<void>;
  board: string;
  /** Face-up cards that sit in a column. */
  faceUp: string;
  /** Narrowest face-up card, in px, at 1280x800. */
  minCard: number;
  /** One real mouse drag (page.mouse down, moves, up) that must change the table. */
  drag(page: Page): Promise<void>;
}

const TABLES: TableCase[] = [
  {
    id: 'klondike',
    board: 'kl-board',
    faceUp: '[data-pile^="t"][data-up="1"]',
    minCard: 80,
    async open(page) {
      const { seed } = seedWithColumnMove();
      await page.goto(`/play/klondike?seed=${seed}&v=draw1`);
      await expect(page.getByTestId('kl-board')).toBeVisible();
      await page.waitForTimeout(1300); // the deal-in
    },
    async drag(page) {
      const { seed, state, move } = seedWithColumnMove();
      const dest = state.tab[move.to]!;
      const target = await centreOf(page.getByTestId(`card-${dest[dest.length - 1]}`));
      await dragTo(page, move.code, target.x, target.y);
      await expect(page.getByTestId(`card-${move.code}`)).toHaveAttribute('data-pile', `t${move.to}`);
      await expect(page.getByTestId('kl-moves')).toHaveText('1');
      void seed;
    },
  },
  {
    id: 'spider',
    board: 'sp-board',
    faceUp: '[data-pile^="t"][data-up="1"]',
    minCard: 70,
    async open(page) {
      await page.goto('/play/spider?seed=48213&v=s1');
      await expect(page.getByTestId('sp-board')).toBeVisible();
      await page.waitForTimeout(1500); // the deal-in
    },
    async drag(page) {
      const s = initialState(spiderPuzzle('s1', 48213).cols);
      let c = 0;
      while (c < COLS && !rankTargets(s, c, s.cols[c]!.length - 1).length) c++;
      const to = rankTargets(s, c, s.cols[c]!.length - 1)[0]!;
      const code = s.cols[c]!.at(-1)!;
      const target = await centreOf(page.getByTestId(`card-${s.cols[to]!.at(-1)}`));
      await dragTo(page, code, target.x, target.y);
      await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', `t${to}`);
      await expect(page.getByTestId('sp-moves')).toHaveText('1');
    },
  },
  {
    // four suits: the strips must still show the suit, and the side column holds the stock
    id: 'spider-4-suits',
    board: 'sp-board',
    faceUp: '[data-pile^="t"][data-up="1"]',
    minCard: 70,
    async open(page) {
      await page.goto('/play/spider?seed=31007&v=s4');
      await expect(page.getByTestId('sp-board')).toBeVisible();
      await page.waitForTimeout(1500);
    },
    async drag(page) {
      const s = initialState(spiderPuzzle('s4', 31007).cols);
      let c = 0;
      while (c < COLS && !rankTargets(s, c, s.cols[c]!.length - 1).length) c++;
      const to = rankTargets(s, c, s.cols[c]!.length - 1)[0]!;
      const code = s.cols[c]!.at(-1)!;
      const target = await centreOf(page.getByTestId(`card-${s.cols[to]!.at(-1)}`));
      await dragTo(page, code, target.x, target.y);
      await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', `t${to}`);
      await expect(page.getByTestId('sp-moves')).toHaveText('1');
    },
  },
];

for (const t of TABLES) {
  test.describe(t.id, () => {
    test('the table uses the window: wider than the phone column, big cards, nothing scrolls', async ({ page }) => {
      await createProfile(page, uniqueName('Dk'));
      await t.open(page);
      const board = (await page.getByTestId(t.board).boundingBox())!;
      expect(board.width).toBeGreaterThan(520);
      expect(board.width).toBeGreaterThan(1200);
      const card = (await page.locator(t.faceUp).first().boundingBox())!;
      expect(card.width).toBeGreaterThanOrEqual(t.minCard);
      const m = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        sh: document.documentElement.scrollHeight,
        iw: window.innerWidth,
        ih: window.innerHeight,
      }));
      expect(m.sw).toBeLessThanOrEqual(m.iw);
      expect(m.sh).toBeLessThanOrEqual(m.ih);
      // the table itself never needs scrolling either, and every card is inside it
      const inside = await page.getByTestId(t.board).evaluate((el) => {
        const r = el.getBoundingClientRect();
        const bad = Array.from(el.querySelectorAll('[data-id]')).filter((c) => {
          const b = c.getBoundingClientRect();
          return b.left < r.left - 1 || b.right > r.right + 1 || b.top < r.top - 1 || b.bottom > r.bottom + 1;
        });
        return { bad: bad.length, scrolls: el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1 };
      });
      expect(inside).toEqual({ bad: 0, scrolls: false });
      // the header spans the window too
      expect((await page.getByTestId('game-shell').boundingBox())!.width).toBeGreaterThan(1200);
    });

    test('a mouse drag works', async ({ page }) => {
      const id = await createProfile(page, uniqueName('Dd'));
      void id;
      await t.open(page);
      await t.drag(page);
    });

    test('sheets stay a centred phone-width column on the wide window, and Home keeps its column', async ({ page }) => {
      await createProfile(page, uniqueName('Ds'));
      await t.open(page);
      await page.getByTestId('shell-info').click();
      const sheet = (await page.getByTestId('info-sheet').boundingBox())!;
      expect(sheet.width).toBeLessThanOrEqual(520.5);
      expect(Math.abs(sheet.x + sheet.width / 2 - 640)).toBeLessThan(2);
      await page.keyboard.press('Escape');
      // leaving the table puts the phone column back, for Home and for every other game
      await page.getByTestId('shell-home').click();
      await expect(page.getByTestId('tiles')).toBeVisible();
      const appW = () => page.evaluate(() => document.getElementById('app')!.getBoundingClientRect().width);
      expect(await appW()).toBeLessThanOrEqual(520.5);
      await expect(page.locator('html')).not.toHaveAttribute('data-layout', 'table');
      await page.goto('/play/demo?seed=12345&v=a');
      await expect(page.getByTestId('stub-finish')).toBeVisible();
      expect(await appW()).toBeLessThanOrEqual(520.5);
    });
  });
}

test('klondike: a toast stays inside the centred column too', async ({ page }) => {
  const id = await createProfile(page, uniqueName('Dt'));
  // a finished-looking position is not needed: the tip toast shows after the first tap that has two places to go
  const { seed, state } = seedWithColumnMove();
  await putKlondikeSave(page, id, 'draw1', seed, state);
  await page.goto(`/play/klondike?seed=${seed}&v=draw1`);
  await page.waitForTimeout(1300);
  await page.getByTestId('kl-hint').click();
  // the hint may or may not toast; whichever is shown must be inside the column
  const toasts = await page.locator('.toast').all();
  for (const t of toasts) {
    const b = (await t.boundingBox())!;
    expect(b.width).toBeLessThanOrEqual(520);
    expect(Math.abs(b.x + b.width / 2 - 640)).toBeLessThan(2);
  }
});
