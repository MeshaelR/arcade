import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import logic from '../games/klondike/index';
import { SEED, tapCard } from './cards';
import { dailySeed } from '../games/core/daily.ts';
import { createProfile, today, uniqueName } from './helpers';

/**
 * The shell around a card table (findings 2, 13, 14, 15, 32, 35, 40): the header row on every phone size and in both
 * orientations, a win that must not change the table's box, and the sheets. Klondike stands for every table game.
 */

const LONG_SEED = 99999;
const sizes = [
  { w: 667, h: 375 }, // iPhone SE on its side
  { w: 844, h: 390 }, // iPhone 14
  { w: 932, h: 430 }, // iPhone 14 Pro Max
  { w: 568, h: 320 }, // the smallest still in use
];

const finishedState = { tab: [[], [], [], [], [], [], []], down: [0, 0, 0, 0, 0, 0, 0], found: [13, 13, 13, 13], stock: [], waste: [], moves: 118, hints: 0, undo: [] };

/** One game's save on the server: unfinished at a given elapsed time, or finished. */
async function putSave(page: Page, player: string, key: string, seed: number, variant: string, o: { done?: boolean; elapsedMs?: number; state?: unknown } = {}) {
  const state = o.state ?? logic.initialState(logic.generate(seed, variant));
  const r = await page.request.put(`/api/progress/${encodeURIComponent(key)}`, {
    data: { player, updatedAt: new Date(Date.now() + 1000).toISOString(), payload: { state, elapsedMs: o.elapsedMs ?? 5000, done: !!o.done, ...(o.done ? { solved: true } : {}), genVersion: logic.genVersion, variant, seed } },
  });
  expect(r.status()).toBe(200);
}

/** Every item of the one-row header sits inside the row, on one line, in order, and the clock and the info button end it. */
async function expectOneRow(page: Page, vw: number, inset = 0) {
  const top = (await page.getByTestId('shell-top').boundingBox())!;
  expect(top.height).toBeLessThanOrEqual(48);
  const ids = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="shell-top"] *')).filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'contents';
    }).length,
  );
  expect(ids).toBeGreaterThan(3);
  // nothing in the row is clipped, wrapped or taller than the row
  const bad = await page.evaluate(() => {
    const row = document.querySelector('[data-testid="shell-top"]')!.getBoundingClientRect();
    const out: string[] = [];
    for (const e of Array.from(document.querySelectorAll('[data-testid="shell-top"] *'))) {
      const r = e.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.top < row.top - 0.5 || r.bottom > row.bottom + 0.5 || r.left < row.left - 0.5 || r.right > row.right + 0.5) out.push(`${e.tagName}.${e.className} outside the row`);
      const cs = getComputedStyle(e);
      if (e.children.length === 0 && e.textContent && e.textContent.trim().length > 2 && cs.display !== 'inline') {
        const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.35;
        if (r.height > lh * 1.6 + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + 2 && !(e instanceof HTMLSelectElement)) out.push(`${e.tagName} "${e.textContent.slice(0, 20)}" wraps (${r.height}px)`);
        if (e.scrollWidth > e.clientWidth + 1 && cs.textOverflow !== 'ellipsis') out.push(`${e.tagName} "${e.textContent.slice(0, 20)}" is clipped`);
      }
    }
    return out;
  });
  expect(bad).toEqual([]);
  // the clock and the info button end the row, at the right
  const info = (await page.getByTestId('shell-info').boundingBox())!;
  expect(vw - inset - (info.x + info.width)).toBeLessThan(16);
  const timer = (await page.getByTestId('shell-timer').boundingBox())!;
  expect(timer.x + timer.width).toBeLessThanOrEqual(info.x + 1);
  expect(info.x - (timer.x + timer.width)).toBeLessThan(16);
  // the title keeps room to be read: its name is not cut down to an ellipsis
  const name = (await page.locator('[data-testid="shell-top"] strong').first().boundingBox())!;
  expect(name.width).toBeGreaterThanOrEqual(60);
  const home = (await page.getByTestId('shell-home').boundingBox())!;
  expect(home.x).toBeGreaterThanOrEqual(inset - 0.5);
  expect(name.x).toBeGreaterThanOrEqual(home.x + home.width - 1);
}

for (const { w, h } of sizes) {
  test.describe(`header on its side, ${w}x${h}`, () => {
    test.use({ viewport: { width: w, height: h } });

    test('a daily: the clock and the info button sit at the right', async ({ page }) => {
      await createProfile(page, uniqueName('Hd'));
      await page.goto('/play/klondike');
      await expect(page.getByTestId('kl-board')).toBeVisible();
      await expectOneRow(page, w);
      await expect(page.getByTestId('shell-subtitle')).toBeVisible();
    });

    test('a random game with a long seed and a variant', async ({ page }) => {
      await createProfile(page, uniqueName('Hr'));
      await page.goto(`/play/klondike?seed=${LONG_SEED}&v=draw3`);
      await expect(page.getByTestId('kl-board')).toBeVisible();
      await expectOneRow(page, w);
      await expect(page.getByTestId('seed-chip')).toHaveText(`#${LONG_SEED}`);
      await expect(page.getByTestId('level-chip')).toBeVisible();
    });

    test('a finished random game: Solved once, the time once, nothing wrapped', async ({ page }) => {
      const id = await createProfile(page, uniqueName('Hf'));
      await putSave(page, id, `klondike:random:draw3:${LONG_SEED}`, LONG_SEED, 'draw3', { done: true, elapsedMs: 3_723_000, state: finishedState });
      await page.goto(`/play/klondike?seed=${LONG_SEED}&v=draw3`);
      await expect(page.getByTestId('result-bar')).toBeVisible();
      await page.keyboard.press('Escape'); // the finished game opens its sheet
      await expect(page.getByTestId('done-sheet')).toHaveCount(0);
      await expectOneRow(page, w);
      await expect(page.getByTestId('shell-timer')).toHaveText('1:02:03');
      await expect(page.getByTestId('shell-top').getByText('1:02:03')).toHaveCount(1);
      await expect(page.getByTestId('shell-top').getByText('Solved')).toHaveCount(1);
    });
  });
}

test.describe('header with a notch on the side', () => {
  test.use({ viewport: { width: 852, height: 393 } });
  test('the row keeps its distance from the notch and still holds together when finished', async ({ page }) => {
    const id = await createProfile(page, uniqueName('Hn'));
    await putSave(page, id, `klondike:random:draw3:${LONG_SEED}`, LONG_SEED, 'draw3', { done: true, elapsedMs: 3_723_000, state: finishedState });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 59, right: 59, top: 0, bottom: 21 } });
    await page.goto(`/play/klondike?seed=${LONG_SEED}&v=draw3`);
    await expect(page.getByTestId('result-bar')).toBeVisible();
    await page.keyboard.press('Escape');
    // a table game runs its felt to the screen edges (no cream strips); the header, the rail and the cards keep to the safe area themselves
    const app = await page.evaluate(() => {
      const cs = getComputedStyle(document.getElementById('app')!);
      return { l: cs.paddingLeft, r: cs.paddingRight };
    });
    expect(app.l).toBe('0px');
    expect(app.r).toBe('0px');
    const felt = (await page.getByTestId('kl-board').boundingBox())!;
    expect(felt.x).toBeLessThanOrEqual(0.5);
    await expectOneRow(page, 852, 59);
    const first = (await page.locator('[data-slot]').first().boundingBox())!;
    expect(first.x, 'the table keeps its places off the notch').toBeGreaterThanOrEqual(59 - 0.5);
    const info = (await page.getByTestId('shell-info').boundingBox())!;
    expect(info.x + info.width).toBeLessThanOrEqual(852 - 59 + 0.5);
  });
});

test.describe('upright on a small phone', () => {
  test.use({ viewport: { width: 360, height: 640 } });

  test('a random table game has one 52 px row of chrome, and the seed and Copy link are in the info sheet', async ({ page }) => {
    await createProfile(page, uniqueName('Hu'));
    await page.goto(`/play/klondike?seed=${LONG_SEED}&v=draw3`);
    await expect(page.getByTestId('kl-board')).toBeVisible();
    const top = (await page.getByTestId('shell-top').boundingBox())!;
    expect(top.height).toBeLessThanOrEqual(56);
    for (const id of ['shell-home', 'level-chip', 'shell-timer', 'shell-info']) {
      const b = (await page.getByTestId(id).boundingBox())!;
      expect(b.y, id).toBeGreaterThanOrEqual(top.y - 0.5);
      expect(b.y + b.height, id).toBeLessThanOrEqual(top.y + top.height + 0.5);
      expect(b.x + b.width, id).toBeLessThanOrEqual(360);
    }
    await expect(page.getByTestId('shell-subtitle')).toHaveText(`Random #${LONG_SEED}`);
    // the felt starts right under the row
    const board = (await page.getByTestId('kl-board').boundingBox())!;
    expect(board.y).toBeLessThanOrEqual(top.y + top.height + 1);
    await page.getByTestId('shell-info').click();
    await expect(page.getByTestId('info-sheet')).toContainText(`#${LONG_SEED}`);
    await page.getByTestId('info-copy-link').click();
    await expect(page.locator('.toast')).toHaveText('Link copied');
  });

  test('a finished game keeps the same row, with Solved in it', async ({ page }) => {
    const id = await createProfile(page, uniqueName('Hv'));
    await putSave(page, id, `klondike:random:draw3:${LONG_SEED}`, LONG_SEED, 'draw3', { done: true, elapsedMs: 83_000, state: finishedState });
    await page.goto(`/play/klondike?seed=${LONG_SEED}&v=draw3`);
    await expect(page.getByTestId('result-bar')).toBeVisible();
    await page.keyboard.press('Escape');
    const top = (await page.getByTestId('shell-top').boundingBox())!;
    expect(top.height).toBeLessThanOrEqual(56);
    const rb = (await page.getByTestId('show-result').boundingBox())!;
    expect(rb.y + rb.height).toBeLessThanOrEqual(top.y + top.height + 0.5);
    expect(rb.x + rb.width).toBeLessThanOrEqual(360);
  });
});

// ── a win must not move the table ──────────────────────────────────────────────────────────────────────────────────

const oneToGo = { ...finishedState, found: [13, 13, 13, 12], tab: [[51], [], [], [], [], [], []], down: [0, 0, 0, 0, 0, 0, 0], moves: 117 };

for (const vp of [
  { name: 'phone', w: 390, h: 844, desktop: false },
  { name: 'laptop', w: 1280, h: 800, desktop: true },
  { name: 'short laptop', w: 1366, h: 650, desktop: true },
]) {
  test.describe(`winning on a ${vp.name} (${vp.w}x${vp.h})`, () => {
    test.use({ viewport: { width: vp.w, height: vp.h }, ...(vp.desktop ? { isMobile: false, hasTouch: false, deviceScaleFactor: 1 } : {}) });

    test('the stage keeps its box from the winning move to the sheet, and a reopened finished game has the same box', async ({ page }) => {
      test.setTimeout(60_000);
      const id = await createProfile(page, uniqueName('Hw'));
      expect(logic.validate!(logic.generate(SEED + 9, 'draw1'), oneToGo)).toBe(true);
      await putSave(page, id, `klondike:random:draw1:${SEED + 9}`, SEED + 9, 'draw1', { state: oneToGo });
      await page.goto(`/play/klondike?seed=${SEED + 9}&v=draw1`);
      await expect(page.getByTestId('kl-board')).toBeVisible();
      await page.waitForTimeout(1200);
      const box = () => page.evaluate(() => {
        const r = (id: string) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
        const b = r('kl-board');
        const t = r('shell-top');
        return { board: [b.x, b.y, b.width, b.height], top: [t.x, t.y, t.width, t.height] };
      });
      const before = await box();
      // sample the boxes on every frame from the winning tap until the sheet is up
      await page.evaluate(() => {
        const w = window as unknown as { __boxes: string[]; __stop: boolean };
        w.__boxes = [];
        w.__stop = false;
        const tick = () => {
          const b = document.querySelector('[data-testid="kl-board"]')!.getBoundingClientRect();
          const t = document.querySelector('[data-testid="shell-top"]')!.getBoundingClientRect();
          w.__boxes.push([b.x, b.y, b.width, b.height, t.height].map((n) => Math.round(n * 10) / 10).join(','));
          if (!w.__stop) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      if (vp.desktop) await page.getByTestId('card-51').click({ position: { x: 8, y: 8 } });
      else await tapCard(page, 51);
      await expect(page.getByTestId('result-bar')).toBeVisible();
      await expect(page.getByTestId('done-sheet')).toBeVisible({ timeout: 15_000 });
      const frames = await page.evaluate(() => {
        const w = window as unknown as { __boxes: string[]; __stop: boolean };
        w.__stop = true;
        return Array.from(new Set(w.__boxes));
      });
      expect(frames, 'the board and the header row never change size or place').toHaveLength(1);
      expect(frames[0]).toBe([...before.board, before.top[3]].map((n) => Math.round(n! * 10) / 10).join(','));
      await page.keyboard.press('Escape');
      await page.reload();
      await expect(page.getByTestId('result-bar')).toBeVisible();
      await page.keyboard.press('Escape');
      const after = await box();
      expect(after.board).toEqual(before.board);
      expect(after.top).toEqual(before.top);
    });
  });
}

// ── sheets ─────────────────────────────────────────────────────────────────────────────────────────────────────────

test.describe('sheets', () => {
  test('opening a sheet does not move the app', async ({ page }) => {
    await createProfile(page, uniqueName('Hs'));
    await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
    await expect(page.getByTestId('kl-board')).toBeVisible();
    await page.evaluate(() => {
      const app = document.getElementById('app')!;
      const w = window as unknown as { __seen: number[] };
      w.__seen = [];
      const tick = () => {
        w.__seen.push(app.scrollTop, document.querySelector('[data-testid="shell-top"]')!.getBoundingClientRect().top);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.getByTestId('shell-info').click();
    await expect(page.getByTestId('info-sheet')).toBeVisible();
    await page.waitForTimeout(500);
    const seen = await page.evaluate(() => Array.from(new Set((window as unknown as { __seen: number[] }).__seen)));
    expect(seen.length, 'the app never scrolled and the header never moved').toBeLessThanOrEqual(2); // scrollTop 0 and the header's top
    expect(await page.evaluate(() => document.getElementById('app')!.scrollTop)).toBe(0);
  });

  for (const { w, h } of [{ w: 844, h: 390 }, { w: 667, h: 375 }, { w: 568, h: 320 }]) {
    test.describe(`on its side ${w}x${h}`, () => {
      test.use({ viewport: { width: w, height: h } });
      test('the finished daily sheet opens whole: every button inside the screen, nothing to scroll', async ({ page }) => {
        const id = await createProfile(page, uniqueName('Hq'));
        const day = today();
        const seed = dailySeed('klondike', day);
        await putSave(page, id, `klondike:daily:${day}`, seed, 'draw1', { done: true, elapsedMs: 83_000, state: finishedState });
        await page.goto('/play/klondike');
        await expect(page.getByTestId('done-sheet')).toBeVisible();
        await page.waitForTimeout(400);
        const sheet = (await page.getByTestId('done-sheet').boundingBox())!;
        expect(sheet.y).toBeGreaterThanOrEqual(0);
        expect(sheet.y + sheet.height).toBeLessThanOrEqual(h + 0.5);
        for (const t of ['share', 'done-new-random', 'done-home']) {
          const b = (await page.getByTestId(t).boundingBox())!;
          expect(b.y, t).toBeGreaterThanOrEqual(0);
          expect(b.y + b.height, t).toBeLessThanOrEqual(h);
          expect(b.height, t).toBeGreaterThanOrEqual(44);
        }
        const scrolls = await page.getByTestId('done-sheet').evaluate((el) => el.scrollHeight - el.clientHeight);
        expect(scrolls).toBeLessThanOrEqual(1);
      });
    });
  }
});

// ── the phone column comes and goes with the page, whichever way the page was reached ──────────────────────────────

test.describe('history on a desktop window', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 });

  test('Back and Forward between a table, Home and a phone game keep data-layout and the width of #app right each time', async ({ page }) => {
    await createProfile(page, uniqueName('Hh'));
    const appW = () => page.evaluate(() => document.getElementById('app')!.getBoundingClientRect().width);
    const isTable = async (yes: boolean) => {
      if (yes) {
        await expect(page.locator('html')).toHaveAttribute('data-layout', 'table');
        await expect(page.getByTestId('kl-board')).toBeVisible();
        expect(await appW()).toBeGreaterThan(1200);
      } else {
        await expect(page.locator('html')).not.toHaveAttribute('data-layout', 'table');
        expect(await appW()).toBeLessThanOrEqual(520.5);
      }
    };
    // Home -> table -> Back -> Forward -> Back -> phone game -> Back -> Forward
    await page.getByTestId('play-klondike').click();
    await isTable(true);
    await page.goBack();
    await expect(page.getByTestId('tiles')).toBeVisible();
    await isTable(false);
    await page.goForward();
    await isTable(true);
    await page.goBack();
    await expect(page.getByTestId('tiles')).toBeVisible();
    await isTable(false);
    await page.getByTestId('play-guess').click();
    await expect(page.getByTestId('game-shell')).toHaveAttribute('data-game', 'guess');
    await isTable(false);
    await page.goBack();
    await expect(page.getByTestId('tiles')).toBeVisible();
    await isTable(false);
    await page.goForward();
    await expect(page.getByTestId('game-shell')).toHaveAttribute('data-game', 'guess');
    await isTable(false);
    // a phone game straight after a table, through the app's own Home button
    await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
    await isTable(true);
    await page.getByTestId('shell-home').click();
    await expect(page.getByTestId('tiles')).toBeVisible();
    await isTable(false);
    // the level button of a table game, and New random puzzle, keep the wide layout
    await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
    await isTable(true);
    await page.getByTestId('level-chip').click();
    await page.getByTestId('challenge-slider').fill('1');
    await expect(page.getByTestId('challenge-level')).toHaveText('Draw 3');
    await page.getByTestId('challenge-play').click();
    await expect(page).toHaveURL(/v=draw3/);
    await isTable(true);
    await page.getByTestId('shell-info').click();
    await page.getByTestId('new-random').click();
    await isTable(true);
  });
});

// ── a daily on a wide window: the clock and the info button end the row, as they do in a random game ───────────────

for (const { w, h, mobile } of [
  { w: 1280, h: 800, mobile: false },
  { w: 768, h: 1024, mobile: true },
]) {
  test.describe(`a daily table game at ${w}x${h}`, () => {
    test.use({ viewport: { width: w, height: h }, ...(mobile ? {} : { isMobile: false, hasTouch: false, deviceScaleFactor: 1 }) });

    for (const [game, board] of [
      ['klondike', 'kl-board'],
      ['spider', 'sp-board'],
    ] as const) {
      test(`${game}: the info button is at the right edge of the header, daily like random`, async ({ page }) => {
        await createProfile(page, uniqueName('Hw'));
        const edge = async () => {
          const top = (await page.getByTestId('shell-top').boundingBox())!;
          const info = (await page.getByTestId('shell-info').boundingBox())!;
          const timer = (await page.getByTestId('shell-timer').boundingBox())!;
          expect(timer.x + timer.width, 'the clock sits just before the info button').toBeLessThanOrEqual(info.x + 1);
          return top.x + top.width - (info.x + info.width);
        };
        await page.goto(`/play/${game}`);
        await expect(page.getByTestId('game-shell')).toHaveAttribute('data-mode', 'daily');
        await expect(page.getByTestId(board)).toBeVisible();
        expect(await edge(), 'daily: the info button reaches the right edge').toBeLessThan(16);
        await page.goto(`/play/${game}?seed=${SEED}`);
        await expect(page.getByTestId('game-shell')).toHaveAttribute('data-mode', 'random');
        await expect(page.getByTestId(board)).toBeVisible();
        expect(await edge(), 'random: the same').toBeLessThan(16);
      });
    }
  });
}
