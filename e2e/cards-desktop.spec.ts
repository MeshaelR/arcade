import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import { SEED, centreOf, dragTo, putKlondikeSave, seedWithColumnMove } from './cards';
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

    test('the mouse: a pointer over a card that can move, the default arrow over one that cannot, never a text cursor, and nothing to select', async ({ page }) => {
      await createProfile(page, uniqueName('Dc'));
      await t.open(page);
      const board = (await page.getByTestId(t.board).boundingBox())!;
      // every card at its own top-left strip: which cursor the pointer would show there
      const cursors = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>('[data-id]')).map((card) => {
          const r = card.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + 6, r.top + 6);
          const top = hit?.closest<HTMLElement>('[data-id]');
          return { id: card.dataset.id!, pile: card.dataset.pile!, up: card.dataset.up === '1', idx: Number(card.dataset.idx), isTop: top === card, cursor: top ? getComputedStyle(top).cursor : '', sel: top ? getComputedStyle(top).userSelect : '' };
        }),
      );
      const seen = cursors.filter((c) => c.isTop);
      expect(seen.length).toBeGreaterThan(20);
      for (const c of seen) {
        expect(['pointer', 'default'], `card ${c.id} in ${c.pile}`).toContain(c.cursor);
        expect(c.sel, `card ${c.id} is not selectable`).toBe('none');
      }
      // a face-down card of a column does nothing when pressed: the plain arrow
      const down = seen.filter((c) => c.pile[0] === 't' && !c.up);
      expect(down.length).toBeGreaterThan(5);
      for (const c of down) expect(c.cursor, `face-down card ${c.id} of ${c.pile}`).toBe('default');
      // the card on top of every column can be picked up, and so can the stock's top card
      const tops = new Map<string, (typeof seen)[number]>();
      for (const c of seen) if (c.pile[0] === 't' && c.up && (!tops.has(c.pile) || c.idx > tops.get(c.pile)!.idx)) tops.set(c.pile, c);
      expect(tops.size).toBeGreaterThan(3);
      for (const c of tops.values()) expect(c.cursor, `top card ${c.id} of ${c.pile}`).toBe('pointer');
      const stockTop = seen.filter((c) => c.pile === 'stock' || c.pile[0] === 's').sort((a, b) => b.idx - a.idx)[0]!;
      expect(stockTop.cursor, 'the stock').toBe('pointer');
      // sweep the pointer over the table: no text cursor anywhere, whatever is under it
      const bad: string[] = [];
      for (let ix = 1; ix < 16; ix++) {
        for (let iy = 1; iy < 10; iy++) {
          const x = board.x + (board.width * ix) / 16;
          const y = board.y + (board.height * iy) / 10;
          await page.mouse.move(x, y);
          const cur = await page.evaluate(([px, py]) => {
            const el = document.elementFromPoint(px!, py!);
            return el ? getComputedStyle(el).cursor : '';
          }, [x, y]);
          if (cur === 'text' || cur === 'auto') bad.push(`${Math.round(x)},${Math.round(y)}:${cur}`);
        }
      }
      expect(bad, 'no text or auto cursor over the table').toEqual([]);
      // a double click and a triple click on a card and on the bare felt select no text
      const top = [...tops.values()][0]!;
      const cb = (await page.getByTestId(`card-${top.id}`).boundingBox())!;
      await page.mouse.dblclick(cb.x + cb.width / 2, cb.y + 10);
      await page.mouse.click(board.x + board.width - 6, board.y + board.height - 6, { clickCount: 3 });
      expect(await page.evaluate(() => String(window.getSelection())), 'nothing is selected').toBe('');
    });

    test('a pile is read as its top card and its control: cards under another card are hidden from screen readers', async ({ page }) => {
      await createProfile(page, uniqueName('Da'));
      await t.open(page);
      const r = await page.evaluate(() => {
        const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-id]'));
        return {
          covered: cards.filter((c) => c.classList.contains('covered')).length,
          coveredShown: cards.filter((c) => c.classList.contains('covered') && c.getAttribute('aria-hidden') !== 'true').length,
          openHidden: cards.filter((c) => !c.classList.contains('covered') && c.getAttribute('aria-hidden') === 'true').length,
          stockShown: cards.filter((c) => /^(stock|s\d)$/.test(c.dataset.pile!) && c.getAttribute('aria-hidden') !== 'true').map((c) => c.dataset.pile!),
          stockAll: cards.filter((c) => /^(stock|s\d)$/.test(c.dataset.pile!)).length,
          faceDownShown: cards.filter((c) => c.dataset.up === '0' && c.getAttribute('aria-hidden') !== 'true').length,
        };
      });
      expect(r.covered, 'a stacked pile exists').toBeGreaterThan(10);
      expect(r.coveredShown, 'every covered card is aria-hidden').toBe(0);
      expect(r.openHidden, 'nothing else is').toBe(0);
      // one card per stock pile is announced (Klondike: one pile; Spider: five), the rest are not
      expect(r.stockShown.length).toBeGreaterThanOrEqual(1);
      expect(new Set(r.stockShown).size, 'one announced card per stock pile').toBe(r.stockShown.length);
      expect(r.stockShown.length).toBeLessThan(r.stockAll);
      // what a screen reader meets: the face-down cards it can reach are counted by role
      await expect(page.getByRole('img', { name: 'Face-down card' })).toHaveCount(r.faceDownShown);
      // and the stock's own control is there to press
      await expect(page.getByRole('button', { name: /^(Draw from the stock|Deal ten cards)/ })).toHaveCount(1);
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
  const { seed, state } = seedWithColumnMove();
  await putKlondikeSave(page, id, 'draw1', seed, state);
  await page.goto(`/play/klondike?seed=${seed}&v=draw1`);
  await page.waitForTimeout(1300);
  // Copy link always answers with a toast ("Link copied", or "Could not copy" where the clipboard is shut), so this cannot pass by showing nothing
  await page.getByTestId('copy-link').click();
  const toast = page.locator('.toast');
  await expect(toast).toHaveCount(1);
  const b = (await toast.boundingBox())!;
  expect(b.width).toBeGreaterThan(40);
  expect(b.width).toBeLessThanOrEqual(520);
  expect(Math.abs(b.x + b.width / 2 - 640)).toBeLessThan(2);
});

test('klondike: laptops and big monitors get the classic table, the cards are as large as the readable column allows, and the fan shows every index', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Dl'));
  // 6 face-down cards under a king-to-ace run: the worst column
  const run = [12, 24, 36, 48, 8, 20, 32, 44, 4, 16, 28, 40, 0];
  const column = [1, 2, 3, 5, 6, 7, ...run];
  const stock = Array.from({ length: 52 }, (_, n) => n).filter((c) => !column.includes(c));
  const tall = { tab: [column, [], [], [], [], [], []], down: [6, 0, 0, 0, 0, 0, 0], found: [0, 0, 0, 0], stock, waste: [], moves: 0, hints: 0, undo: [] };
  await putKlondikeSave(page, id, 'draw1', SEED + 9, tall as never);
  for (const [w, h, minCw, maxCw] of [[1366, 768, 72, 140], [1280, 800, 72, 140], [1920, 1080, 120, 150], [1024, 768, 60, 140]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`/play/klondike?seed=${SEED + 9}&v=draw1`);
    await expect(page.getByTestId(`card-${column[18]}`)).toBeVisible();
    await page.waitForTimeout(1300);
    const stockB = (await page.getByTestId('slot-stock').boundingBox())!;
    const f0 = (await page.getByTestId('slot-f0').boundingBox())!;
    const t0 = (await page.getByTestId('slot-t0').boundingBox())!;
    expect(Math.abs(stockB.y - f0.y), `${w}x${h}: stock and foundations share the top row`).toBeLessThan(1);
    expect(t0.y, `${w}x${h}: the columns are below it`).toBeGreaterThan(stockB.y + stockB.height - 1);
    expect(stockB.width, `${w}x${h} card width`).toBeGreaterThanOrEqual(minCw);
    expect(stockB.width, `${w}x${h} card width`).toBeLessThanOrEqual(maxCw);
    const board = (await page.getByTestId('kl-board').boundingBox())!;
    const ys: number[] = [];
    for (const c of column) ys.push((await page.getByTestId(`card-${c}`).boundingBox())!.y);
    const band = Math.max(15, Math.min(34, Math.round(stockB.width * 0.3)));
    for (let i = 6; i < 18; i++) expect(ys[i + 1]! - ys[i]!, `${w}x${h}: face-up step ${i}`).toBeGreaterThanOrEqual(Math.round(band * 0.85) - 0.6); // the classic table sizes its card for 85% of the band
    const last = (await page.getByTestId(`card-${column[18]}`).boundingBox())!;
    expect(last.y + last.height).toBeLessThanOrEqual(board.y + board.height + 0.5);
  }
});

test('a laptop browser window: the header is one row, the table keeps the classic arrangement at every height, and the cards are not tiny', async ({ page }) => {
  test.setTimeout(60_000);
  await createProfile(page, uniqueName('Dh'));
  for (const [w, h] of [[1366, 670], [1366, 650], [1366, 625], [1280, 600]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
    await expect(page.getByTestId('kl-board')).toBeVisible();
    await page.waitForTimeout(1300);
    // title, picker, Copy link, clock and info in one row; the seed is said once (the subtitle), not twice
    const top = (await page.getByTestId('shell-top').boundingBox())!;
    expect(top.height, `${w}x${h}: header height`).toBeLessThan(64);
    await expect(page.getByTestId('seed-chip')).toBeHidden();
    await expect(page.getByTestId('shell-subtitle')).toContainText(String(SEED));
    await expect(page.getByTestId('copy-link')).toBeVisible();
    const stock = (await page.getByTestId('slot-stock').boundingBox())!;
    const t0 = (await page.getByTestId('slot-t0').boundingBox())!;
    expect(t0.y, `${w}x${h}: classic (columns below the stock), not the phone-on-its-side arrangement`).toBeGreaterThan(stock.y + stock.height - 1);
    expect(stock.width, `${w}x${h}: card width`).toBeGreaterThanOrEqual(60);
  }
});
