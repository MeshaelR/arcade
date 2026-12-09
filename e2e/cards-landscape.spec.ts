import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import logic from '../games/klondike/index';
import { SEED, putKlondikeSave, solutionFor, sourceOfMove, tapCard } from './cards';
import { createProfile, uniqueName } from './helpers';
import { COLS, initialState, rankTargets } from '../games/spider/rules';
import { spiderPuzzle } from './cards';
import { sourceCard } from '../games/klondike/rules';

/**
 * The card tables on a phone turned on its side (project landscape-844: 844x390, touch). They are played that way: no
 * "turn your phone upright" notice, the clock runs, the header is one compact row, and the table has the height.
 * TO ADD A GAME (Spider): append one entry to TABLES: how to open it, the table's testid, a face-up tableau card
 * selector, and one tap that must move a card.
 */
interface TableCase {
  id: string;
  open(page: Page): Promise<void>;
  board: string;
  faceUp: string;
  /** Narrowest face-up card, in px. */
  minCard: number;
  /** One tap that must change the table. */
  tap(page: Page): Promise<void>;
}

const TABLES: TableCase[] = [
  {
    id: 'klondike',
    board: 'kl-board',
    faceUp: '[data-pile^="t"][data-up="1"]',
    minCard: 40,
    async open(page) {
      await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
      await expect(page.getByTestId('kl-board')).toBeVisible();
      await page.waitForTimeout(1300);
    },
    async tap(page) {
      // the solution's first move is an ace from a column to its foundation
      const { p, plan } = solutionFor('draw1', SEED);
      const st = logic.initialState(p);
      const code = sourceCard(st, sourceOfMove(st, plan[0]!));
      await tapCard(page, code);
      await expect(page.getByTestId('kl-moves')).toHaveText('1');
      await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', /^f\d$/);
    },
  },
  {
    id: 'spider',
    board: 'sp-board',
    faceUp: '[data-pile^="t"][data-up="1"]',
    minCard: 44,
    async open(page) {
      await page.goto('/play/spider?seed=48213&v=s1');
      await expect(page.getByTestId('sp-board')).toBeVisible();
      await page.waitForTimeout(1500);
    },
    async tap(page) {
      const s = initialState(spiderPuzzle('s1', 48213).cols);
      let c = 0;
      while (c < COLS && !rankTargets(s, c, s.cols[c]!.length - 1).length) c++;
      const code = s.cols[c]!.at(-1)!;
      const to = rankTargets(s, c, s.cols[c]!.length - 1)[0]!;
      await tapCard(page, code);
      await expect(page.getByTestId('sp-moves')).toHaveText('1');
      await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', `t${to}`);
    },
  },
  {
    // four suits: the strips must still show the suit, and the side column holds the stock
    id: 'spider-4-suits',
    board: 'sp-board',
    faceUp: '[data-pile^="t"][data-up="1"]',
    minCard: 44,
    async open(page) {
      await page.goto('/play/spider?seed=31007&v=s4');
      await expect(page.getByTestId('sp-board')).toBeVisible();
      await page.waitForTimeout(1500);
    },
    async tap(page) {
      const s = initialState(spiderPuzzle('s4', 31007).cols);
      let c = 0;
      while (c < COLS && !rankTargets(s, c, s.cols[c]!.length - 1).length) c++;
      const code = s.cols[c]!.at(-1)!;
      const to = rankTargets(s, c, s.cols[c]!.length - 1)[0]!;
      await tapCard(page, code);
      await expect(page.getByTestId('sp-moves')).toHaveText('1');
      await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', `t${to}`);
    },
  },
];

for (const t of TABLES) {
  test.describe(t.id, () => {
    test('plays on its side: no turn-upright notice, the clock runs, cards are big enough, the header is one slim row', async ({ page }) => {
      await createProfile(page, uniqueName('Lc'));
      await t.open(page);
      await expect(page.getByTestId('turn-upright')).toHaveCount(0);
      await expect(page.getByTestId(t.board)).toBeVisible();
      const card = (await page.locator(t.faceUp).first().boundingBox())!;
      expect(card.width).toBeGreaterThanOrEqual(t.minCard);
      // one row, at most 48 px, holding the title, the random-puzzle bar and the clock
      const top = (await page.getByTestId('shell-top').boundingBox())!;
      expect(top.height).toBeLessThanOrEqual(48);
      for (const id of ['shell-home', 'seed-chip', 'variant-select', 'copy-link', 'shell-timer', 'shell-info']) {
        const b = (await page.getByTestId(id).boundingBox())!;
        expect(b.y, id).toBeGreaterThanOrEqual(top.y - 0.5);
        expect(b.y + b.height, id).toBeLessThanOrEqual(top.y + top.height + 0.5);
        expect(b.x + b.width, id).toBeLessThanOrEqual(844);
      }
      // the table has the rest of the height, and the page does not scroll
      const board = (await page.getByTestId(t.board).boundingBox())!;
      expect(board.y).toBeLessThanOrEqual(top.y + top.height + 1);
      expect(board.y + board.height).toBeGreaterThan(380);
      expect(board.height).toBeGreaterThan(330);
      const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, iw: innerWidth, ih: innerHeight }));
      expect(m.sw).toBeLessThanOrEqual(m.iw);
      expect(m.sh).toBeLessThanOrEqual(m.ih);
      // the clock keeps running
      await page.waitForTimeout(1700);
      await expect(page.getByTestId('shell-timer')).not.toHaveText('0:00');
    });

    test('a tap moves a card', async ({ page }) => {
      await createProfile(page, uniqueName('Lt'));
      await t.open(page);
      await t.tap(page);
    });
  });
}

test('klondike on its side: the buttons are a rail beside the table, and a finished game folds its result into the header', async ({ page }) => {
  const id = await createProfile(page, uniqueName('Lr'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await page.waitForTimeout(1200);
  const board = (await page.getByTestId('kl-board').boundingBox())!;
  for (const b of ['kl-undo', 'kl-hint', 'kl-restart']) {
    const r = (await page.getByTestId(b).boundingBox())!;
    expect(r.x, b).toBeGreaterThanOrEqual(board.x + board.width - 0.5); // beside the table, not over it
    expect(r.x + r.width, b).toBeLessThanOrEqual(844);
    expect(r.y + r.height, b).toBeLessThanOrEqual(390);
    expect(r.width, b).toBeGreaterThanOrEqual(44);
  }
  // stock and waste stand in a column at the left, the foundations in a column at the right
  const stock = (await page.getByTestId('slot-stock').boundingBox())!;
  const f0 = (await page.getByTestId('slot-f0').boundingBox())!;
  const t0 = (await page.getByTestId('slot-t0').boundingBox())!;
  const t6 = (await page.getByTestId('slot-t6').boundingBox())!;
  expect(stock.x + stock.width).toBeLessThan(t0.x);
  expect(f0.x).toBeGreaterThan(t6.x + t6.width - 1);
  expect(t0.y).toBeLessThan(board.y + 14); // the tableau uses the full height, from the top

  // a finished game: the result bar joins the one compact row
  const p = logic.generate(SEED, 'draw1');
  const done = { tab: [[], [], [], [], [], [], []], down: [0, 0, 0, 0, 0, 0, 0], found: [13, 13, 13, 13], stock: [], waste: [], moves: 118, hints: 0, undo: [] };
  expect(logic.validate!(p, done)).toBe(true);
  const key = await putKlondikeSave(page, id, 'draw1', SEED + 5, done as never);
  // mark that save finished
  const put = await page.request.put(`/api/progress/${encodeURIComponent(key)}`, {
    data: { player: id, updatedAt: new Date(Date.now() + 1000).toISOString(), payload: { state: done, elapsedMs: 80_000, done: true, solved: true, genVersion: logic.genVersion, variant: 'draw1', seed: SEED + 5 } },
  });
  expect(put.status()).toBe(200);
  await page.goto(`/play/klondike?seed=${SEED + 5}&v=draw1`);
  await expect(page.getByTestId('result-bar')).toBeVisible();
  const top = (await page.getByTestId('shell-top').boundingBox())!;
  expect(top.height).toBeLessThanOrEqual(48);
  const rb = (await page.getByTestId('show-result').boundingBox())!;
  expect(rb.y).toBeGreaterThanOrEqual(top.y - 0.5);
  expect(rb.y + rb.height).toBeLessThanOrEqual(top.y + top.height + 0.5);
  await expect(page.locator('[data-pile^="f"]')).toHaveCount(52);
});
