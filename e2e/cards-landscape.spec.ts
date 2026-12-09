import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import logic from '../games/klondike/index';
import { SEED, putKlondikeSave, putSpiderSave, solutionFor, sourceOfMove, tapCard } from './cards';
import { createProfile, uniqueName } from './helpers';
import { COLS, initialState, rankTargets } from '../games/spider/rules';
import { spiderPuzzle } from './cards';
import { allFaceUp, play, sourceCard } from '../games/klondike/rules';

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
      // one row, at most 48 px, holding the title, the random-puzzle bar and the clock (Copy link lives in the info sheet: shell-table.spec.ts)
      const top = (await page.getByTestId('shell-top').boundingBox())!;
      expect(top.height).toBeLessThanOrEqual(48);
      for (const id of ['shell-home', 'seed-chip', 'variant-select', 'shell-timer', 'shell-info']) {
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

test('klondike on its side: the status stacks in the rail, the floating Auto-finish button covers no card, and the foot of the table clears the home indicator', async ({ page }) => {
  const id = await createProfile(page, uniqueName('Ls'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await page.waitForTimeout(1200);
  // "Stock 24", "Waste 0" and "0 moves" are three lines of their own: no separator left dangling at the end of one
  const parts = await page.locator('[data-testid="kl-status"] .part').all();
  expect(parts).toHaveLength(3);
  const ys = [];
  for (const p of parts) ys.push((await p.boundingBox())!.y);
  expect(new Set(ys.map((y) => Math.round(y))).size, 'every part on its own line').toBe(3);
  for (const p of parts) expect(((await p.innerText()).trim()).endsWith('·')).toBe(false);

  // an every-card-face-up position: the solver confirms the win; the floating button shows only if it covers no card
  const { p, plan } = solutionFor('draw1', SEED);
  let st = logic.initialState(p);
  let i = 0;
  while (!allFaceUp(st)) st = play(st, plan[i++]!, p.draw)!;
  await putKlondikeSave(page, id, 'draw1', SEED, st, 90_000);
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-finish')).toBeVisible();
  await page.waitForTimeout(400);
  const fl = await page.getByTestId('kl-autofinish').boundingBox();
  if (fl) {
    for (const c of await page.locator('[data-id]').all()) {
      const b = (await c.boundingBox())!;
      expect(b.x < fl.x + fl.width && fl.x < b.x + b.width && b.y < fl.y + fl.height && fl.y < b.y + b.height, `card ${await c.getAttribute('data-id')} under the floating button`).toBe(false);
    }
  }

  // the home indicator: with a 24 px bottom inset the tallest column (6 down, K..A up) ends above it
  const run = [12, 24, 36, 48, 8, 20, 32, 44, 4, 16, 28, 40, 0];
  const hidden = [1, 2, 3, 5, 6, 7];
  const column = [...hidden, ...run];
  const stock = Array.from({ length: 52 }, (_, n) => n).filter((c) => !column.includes(c));
  const tall = { tab: [column, [], [], [], [], [], []], down: [6, 0, 0, 0, 0, 0, 0], found: [0, 0, 0, 0], stock, waste: [], moves: 0, hints: 0, undo: [] };
  await putKlondikeSave(page, id, 'draw1', SEED + 9, tall as never);
  await page.goto(`/play/klondike?seed=${SEED + 9}&v=draw1`);
  await expect(page.getByTestId(`card-${column[18]}`)).toBeVisible();
  await page.waitForTimeout(1300);
  const board = (await page.getByTestId('kl-board').boundingBox())!;
  const lowestOf = async () => {
    let lowest = 0;
    for (const c of column) {
      const b = (await page.getByTestId(`card-${c}`).boundingBox())!;
      lowest = Math.max(lowest, b.y + b.height);
    }
    return lowest;
  };
  const before = await lowestOf();
  expect(before).toBeLessThanOrEqual(board.y + board.height + 0.5);
  await page.evaluate(() => document.documentElement.style.setProperty('--sab', '24px'));
  await page.waitForTimeout(600);
  expect(await lowestOf(), 'the last card ends above the inset').toBeLessThanOrEqual(board.y + board.height - 24 + 0.5);
  for (const f of ['slot-f0', 'slot-f1', 'slot-f2', 'slot-f3']) {
    const b = (await page.getByTestId(f).boundingBox())!;
    expect(b.y + b.height, f).toBeLessThanOrEqual(board.y + board.height - 24 + 0.5);
  }
});

// ---- the safe areas of a phone on its side, and the rail's status line --------------------------------------

/** What a notched phone on its side reports: 47 px at the left and right (the notch, and the same on the far side), 21 px at the bottom. */
async function notch(page: Page, l = 47, r = 47, b = 21) {
  await page.evaluate(
    ([a, c, d]) => {
      const st = document.documentElement.style;
      st.setProperty('--sal', `${a}px`);
      st.setProperty('--sar', `${c}px`);
      st.setProperty('--sab', `${d}px`);
    },
    [l, r, b],
  );
  await page.waitForTimeout(700);
}

for (const t of TABLES) {
  test(`${t.id} on a notched phone: the felt runs to the edge, the cards and every control stay inside the safe area`, async ({ page }) => {
    await createProfile(page, uniqueName('Ln'));
    await t.open(page);
    await notch(page);
    const app = (await page.locator('#app').boundingBox())!;
    expect(app.x).toBeLessThanOrEqual(0.5);
    expect(app.width).toBeGreaterThanOrEqual(843.5);
    // the felt starts at the screen edge: no cream strip beside the table
    const board = (await page.getByTestId(t.board).boundingBox())!;
    expect(board.x, 'the felt reaches the left edge').toBeLessThanOrEqual(0.5);
    const felt = await page.getByTestId(t.board).evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundImage, w: el.getBoundingClientRect().width };
    });
    expect(felt.bg).toContain('gradient');
    // cards, places, drop strips: inside the frame (left inset 47, up to the rail at the right), and above the bottom inset
    const rail = await page.evaluate(() => document.querySelector('.panel')!.getBoundingClientRect().left);
    for (const c of await page.locator('[data-id], [data-slot]').all()) {
      const b = (await c.boundingBox())!;
      expect(b.x, `${await c.getAttribute('data-testid')} left of the notch`).toBeGreaterThanOrEqual(47 - 0.5);
      expect(b.x + b.width, `${await c.getAttribute('data-testid')} past the rail`).toBeLessThanOrEqual(rail + 0.5);
      expect(b.y + b.height, `${await c.getAttribute('data-testid')} under the home indicator`).toBeLessThanOrEqual(390 - 21 + 0.5);
    }
    // the controls: header row and rail buttons are inside the safe area on both sides
    for (const id of ['shell-home', 'shell-info', 'shell-timer']) {
      const b = (await page.getByTestId(id).boundingBox())!;
      expect(b.x, id).toBeGreaterThanOrEqual(47 - 0.5);
      expect(b.x + b.width, id).toBeLessThanOrEqual(844 - 47 + 0.5);
    }
    for (const bt of await page.locator('.panel button').all()) {
      const b = (await bt.boundingBox())!;
      expect(b.x + b.width).toBeLessThanOrEqual(844 - 47 + 0.5);
      expect(b.y + b.height).toBeLessThanOrEqual(390 - 21 + 0.5);
    }
    // and the game still works with the notch: a tap moves a card
    await t.tap(page);
  });
}

test('the rail status never wraps a line or leaves a separator dangling, in both games, down to a 568x320 phone', async ({ page }) => {
  test.setTimeout(120_000);
  const id = await createProfile(page, uniqueName('Lw'));
  // the widest numbers a rail will see: a four-digit move count and a double-digit stock
  const kp = logic.generate(SEED, 'draw3');
  await putKlondikeSave(page, id, 'draw3', SEED, { ...logic.initialState(kp), moves: 1234 }, 5000);
  const sp = spiderPuzzle('s1', 48213);
  await putSpiderSave(page, id, 's1', 48213, { ...initialState(sp.cols), moves: 1234 }, 5000);
  for (const [w, h] of [[844, 390], [667, 375], [568, 320]] as const) {
    await page.setViewportSize({ width: w, height: h });
    for (const [url, board] of [[`/play/klondike?seed=${SEED}&v=draw3`, 'kl-board'], ['/play/spider?seed=48213&v=s1', 'sp-board']] as const) {
      await page.goto(url);
      await expect(page.getByTestId(board)).toBeVisible();
      await page.waitForTimeout(900);
      const lines = await page.locator('.panel .status').first().evaluate((st) => {
        const rail = st.getBoundingClientRect();
        const out: { text: string; h: number; lh: number; over: boolean; spill: boolean; lines: number; want: number; stat: boolean }[] = [];
        for (const e of st.querySelectorAll<HTMLElement>('.part, .score')) {
          if (e.classList.contains('sr')) continue;
          const cs = getComputedStyle(e);
          // lines drawn: the distinct tops of the text's boxes. A count with its word ("1234" over "moves") is a stat of two lines, by design.
          const tops = new Set<number>();
          let spill = false;
          const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
          for (let t = walk.nextNode(); t; t = walk.nextNode()) {
            if (!(t.textContent ?? '').trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(t);
            for (const r of Array.from(range.getClientRects())) {
              if (r.width <= 0) continue;
              tops.add(Math.round(r.top));
              if (r.left < rail.left - 0.5 || r.right > rail.right + 0.5) spill = true; // drawn outside the rail
            }
          }
          const n = e.querySelector<HTMLElement>('.n');
          const stat = !!n && getComputedStyle(n).display === 'block';
          out.push({ text: (e.textContent ?? '').trim(), h: e.getBoundingClientRect().height, lh: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.25, over: e.scrollWidth > e.clientWidth + 1 || spill, spill, lines: tops.size, want: stat ? 2 : 1, stat });
        }
        return { out, inner: (st as HTMLElement).innerText, over: st.scrollWidth > st.clientWidth + 1 };
      });
      expect(lines.out.length, `${url} at ${w}x${h}`).toBeGreaterThanOrEqual(2);
      expect(lines.out.filter((l) => l.stat).map((l) => l.text.split(' ')[0]), `${url} at ${w}x${h}: the 4-digit move count is stood on its own line`).toContain('1234');
      for (const l of lines.out) {
        expect(l.lines, `${url} at ${w}x${h}: "${l.text}" is ${l.want === 2 ? 'a count over its word' : 'one line'}`).toBe(l.want);
        expect(l.h, `${url} at ${w}x${h}: "${l.text}" is ${l.want} line(s) high`).toBeLessThanOrEqual(l.lh * 1.2 * l.want);
        expect(l.over, `${url} at ${w}x${h}: "${l.text}" fits the rail`).toBe(false);
        expect(l.text.endsWith('·') || l.text.startsWith('·')).toBe(false);
      }
      expect(lines.inner, `${url} at ${w}x${h}: no separator is drawn in the rail`).not.toContain('·');
      expect(lines.over).toBe(false);
    }
  }
});
