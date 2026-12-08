import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import { ELEMENTS, N } from '../games/alchemy/data.ts';
import { combine, initialState, nextMove } from '../games/alchemy/engine.ts';
import type { AlchemyState } from '../games/alchemy/engine.ts';
import { createProfile, profileId, saveOnServer, uniqueName } from './helpers';

const id = (i: number) => ELEMENTS[i]!.id;
const el = (page: Page, i: number) => page.getByTestId(`el-${id(i)}`);
const count = (page: Page) => page.getByTestId('progress');

/** The solution, derived from the game logic: the scripted player's sequence of pairs that each make something new. */
function solution(): { a: number; b: number; result: number }[] {
  const moves: { a: number; b: number; result: number }[] = [];
  let s: AlchemyState = initialState();
  for (let r = nextMove(s); r; r = nextMove(s)) {
    moves.push({ a: r.a, b: r.b, result: r.result });
    s = combine(s, r.a, r.b).state;
  }
  return moves;
}

async function play(page: Page, a: number, b: number, n: number) {
  await el(page, a).click();
  await el(page, b).click();
  // polled every 30 ms: the default expect back-off would add ~0.3 s to each of the 232 taps
  await page.waitForFunction(
    (want) => document.querySelector('[data-testid="progress"]')?.textContent?.trim().startsWith(want),
    `${n}/${N}`,
    { polling: 30, timeout: 8000 },
  );
}

test('plays the sandbox to 120/120 through the UI and sees the completion sheet', async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' }); // no smooth scrolling: taps land on settled cells
  await createProfile(page, uniqueName('Alc'));
  await page.goto('/play/alchemy');
  await expect(page.getByTestId('alchemy')).toBeVisible();
  await expect(count(page)).toHaveText(/^4\/120/);
  for (const i of [0, 1, 2, 3]) await expect(el(page, i)).toBeVisible();

  const moves = solution();
  expect(moves).toHaveLength(N - 4);

  // a first discovery shows the card with its why line, and the slots empty again
  const [first, ...rest] = moves;
  await el(page, first!.a).click();
  await expect(page.getByTestId('slot-a')).toContainText(ELEMENTS[first!.a]!.name);
  await el(page, first!.b).click();
  await expect(page.getByTestId('discovery-card')).toBeVisible();
  await expect(page.getByTestId('discovery-name')).toHaveText(/\S/);
  await expect(page.getByTestId('discovery-why')).toHaveText(/\S/);
  await expect(count(page)).toHaveText(/^5\/120/);
  await expect(page.getByTestId('slot-a')).not.toContainText(ELEMENTS[first!.a]!.name);

  // a pair that makes nothing: feedback says so, and trying it again says it was tried (no modal)
  const air = 3;
  const water = 1;
  await el(page, air).click();
  await el(page, water).click();
  await expect(page.getByTestId('feedback')).toContainText('nothing happens');
  await expect(page.getByTestId('tray')).toHaveAttribute('data-busy', 'false');
  await el(page, water).click();
  await el(page, air).click();
  await expect(page.getByTestId('feedback')).toContainText('already tried');
  await expect(page.getByTestId('tray')).toHaveAttribute('data-busy', 'false');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // tapping a slot clears it
  await el(page, air).click();
  await expect(page.getByTestId('slot-a')).toContainText('Air');
  await page.getByTestId('slot-a').click();
  await expect(page.getByTestId('slot-a')).not.toContainText('Air');

  // a hint names a discovered element and is counted
  await page.getByTestId('hint-btn').click();
  await expect(page.getByTestId('hint-count')).toHaveText('1');
  await expect(page.getByTestId('feedback')).toContainText('can still make something new');

  // search (16 px font) and sort
  const search = page.getByTestId('search');
  expect(await search.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
  await search.fill('zzz');
  await expect(page.getByText('No element matches')).toBeVisible();
  await search.fill('wat');
  await expect(el(page, water)).toBeVisible();
  await expect(el(page, air)).toHaveCount(0);
  await page.getByTestId('search-clear').click();
  await page.getByTestId('sort-toggle').click();
  await expect(page.getByTestId('sort-toggle')).toContainText('A–Z');
  const names = await page.locator('[data-testid^="el-"] .nm').allTextContents();
  expect(names).toEqual([...names].sort((x, y) => x.localeCompare(y)));
  await page.getByTestId('sort-toggle').click();

  // the rest of the game
  let n = 5;
  for (const m of rest) await play(page, m.a, m.b, ++n);
  expect(n).toBe(N);

  const sheet = page.getByTestId('alchemy-complete').or(page.getByTestId('done-sheet')).first();
  await expect(sheet).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(count(page)).toContainText('120/120');
  await expect(page.getByTestId('hint-btn')).toBeDisabled();

  // the game stays browsable after
  await page.getByTestId('search').fill('mer');
  await expect(page.getByTestId('el-mermaid')).toBeVisible();
});

test('a reload in the middle of a game restores the save', async ({ page }) => {
  const name = uniqueName('Alr');
  await createProfile(page, name);
  const pid = await profileId(page);
  await page.goto('/play/alchemy');
  const moves = solution().slice(0, 12);
  let n = 4;
  for (const m of moves) await play(page, m.a, m.b, ++n);
  await page.getByTestId('hint-btn').click();
  await expect(page.getByTestId('hint-count')).toHaveText('1');

  // the debounced push reaches the server, with the count as its summary
  await expect.poll(async () => (await saveOnServer(page, pid, 'alchemy:sandbox'))?.state ? 1 : 0).toBe(1);
  await expect
    .poll(async () => ((await saveOnServer(page, pid, 'alchemy:sandbox'))?.state as AlchemyState | undefined)?.found.length)
    .toBe(16);

  await page.reload();
  await expect(count(page)).toHaveText(/^16\/120/);
  await expect(page.getByTestId('hint-count')).toHaveText('1');
  for (const m of moves) await expect(el(page, m.a)).toBeVisible();
  // the tried pairs came back too: repeating the first move is recognised
  await el(page, moves[0]!.a).click();
  await el(page, moves[0]!.b).click();
  await expect(page.getByTestId('feedback')).toContainText('already found');
  await expect(count(page)).toHaveText(/^16\/120/);

  // and a fresh device (new context sharing only the server) gets the same progress
  const fresh = await page.context().browser()!.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p2 = await fresh.newPage();
  await p2.goto('/');
  await p2.evaluate(([i, nm]) => localStorage.setItem('arcade.profile', JSON.stringify({ id: i, name: nm })), [pid, name]);
  await p2.goto('/play/alchemy');
  await expect(count(p2)).toHaveText(/^16\/120/);
  await fresh.close();
});

test('layout: tray pinned low and visible, 4 columns, 44 px targets, light and dark, three phone sizes', async ({ page }, info) => {
  await createProfile(page, uniqueName('Alv'));
  for (const [w, h] of [
    [390, 844],
    [360, 640],
    [430, 932],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/play/alchemy');
      await expect(count(page)).toBeVisible();
      const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
      expect(m.sw).toBeLessThanOrEqual(m.iw);
      const tray = (await page.getByTestId('tray').boundingBox())!;
      expect(tray.y + tray.height).toBeLessThanOrEqual(h + 0.5);
      expect(tray.y).toBeGreaterThan(h * 0.55); // input sits in the lower part of the screen
      for (const t of ['slot-a', 'slot-b', 'hint-btn', 'sort-toggle', 'search']) {
        const b = (await page.getByTestId(t).boundingBox())!;
        expect(b.height, t).toBeGreaterThanOrEqual(44);
      }
      const xs = new Set<number>();
      for (const i of [0, 1, 2, 3]) xs.add(Math.round((await el(page, i).boundingBox())!.x));
      expect(xs.size).toBe(4); // one row of four columns
      if (process.env.ALCHEMY_SHOTS) await page.screenshot({ path: `${process.env.ALCHEMY_SHOTS}/alchemy-${w}x${h}-${scheme}.png` });
    }
  }
  void info;
});

test('chained discoveries keep their card, input is never dropped after a failure, search clears on tap, Escape clears the tray', async ({ page }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await createProfile(page, uniqueName('Alu'));
  await page.goto('/play/alchemy');
  await expect(count(page)).toHaveText(/^4\/120/);
  const [m0, m1] = solution();

  // two discoveries about 3 s apart: the second card must still be up 2 s after it opened (it used to vanish after 0.3 s)
  await play(page, m0!.a, m0!.b, 5);
  await page.waitForTimeout(3000);
  await play(page, m1!.a, m1!.b, 6);
  await page.waitForTimeout(2000);
  await expect(page.getByTestId('discovery-card')).toBeVisible();
  await expect(page.getByTestId('discovery-name')).toHaveText(ELEMENTS[m1!.result]!.name);

  // the first tap of the next pair lands while the failed pair is still shaking
  await el(page, 3).click(); // Air
  await el(page, 1).click(); // Water: nothing happens
  await expect(page.getByTestId('feedback')).toContainText('nothing happens');
  await el(page, 2).click(); // Fire, straight away
  await expect(page.getByTestId('slot-a')).toContainText('Fire');
  await expect(page.getByTestId('slot-b')).not.toContainText('Air');
  await page.waitForTimeout(600); // the old shake timer must not clear the new tap
  await expect(page.getByTestId('slot-a')).toContainText('Fire');
  await page.getByTestId('slot-a').click();

  // a search is cleared by tapping a result, and the box keeps focus for the next one
  const search = page.getByTestId('search');
  await search.fill('wa');
  await el(page, 1).click();
  await expect(page.getByTestId('slot-a')).toContainText('Water');
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();

  // keyboard flow: Escape in the search box empties the tray
  await page.getByTestId('slot-a').click();
  await search.fill('fir');
  await search.press('Enter');
  await expect(page.getByTestId('slot-a')).toContainText('Fire');
  await search.press('Escape');
  await expect(page.getByTestId('slot-a')).not.toContainText('Fire');
});

test('two devices open at once never lose each other\'s discoveries', async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const name = uniqueName('Alt');
  await createProfile(page, name);
  const pid = await profileId(page);
  await page.goto('/play/alchemy');
  await expect(count(page)).toHaveText(/^4\/120/);

  // two pairs that each make something new, after the first discovery, with different results
  const [first] = solution();
  const s = combine(initialState(), first!.a, first!.b).state;
  const fresh: { a: number; b: number; result: number }[] = [];
  for (const a of s.found) {
    for (const b of s.found) {
      if (b < a) continue;
      const o = combine(s, a, b).outcome;
      if (o.kind !== 'new') continue;
      const result = o.recipe.result;
      if (!fresh.some((f) => f.result === result)) fresh.push({ a, b, result });
    }
  }
  expect(fresh.length).toBeGreaterThanOrEqual(2);

  await play(page, first!.a, first!.b, 5);
  await expect.poll(async () => ((await saveOnServer(page, pid, 'alchemy:sandbox'))?.state as AlchemyState | undefined)?.found.length).toBe(5);

  // device B opens now, with 5 found, while A stays open
  const b = await page.context().browser()!.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const pb = await b.newPage();
  await pb.emulateMedia({ reducedMotion: 'reduce' });
  await pb.goto('/');
  await pb.evaluate(([i, nm]) => localStorage.setItem('arcade.profile', JSON.stringify({ id: i, name: nm })), [pid, name]);
  await pb.goto('/play/alchemy');
  await expect(count(pb)).toHaveText(/^5\/120/);
  await play(pb, fresh[0]!.a, fresh[0]!.b, 6);
  await expect.poll(async () => ((await saveOnServer(page, pid, 'alchemy:sandbox'))?.state as AlchemyState | undefined)?.found.length).toBe(6);

  // A still shows 5 and makes its own discovery: the server must end with both, not only A's
  await el(page, fresh[1]!.a).click();
  await el(page, fresh[1]!.b).click();
  await expect(page.getByTestId('discovery-card')).toBeVisible();
  await expect
    .poll(async () => ((await saveOnServer(page, pid, 'alchemy:sandbox'))?.state as AlchemyState | undefined)?.found.length, { timeout: 15_000 })
    .toBe(7);
  await expect(count(page)).toHaveText(/^7\/120/);
  await b.close();
});
