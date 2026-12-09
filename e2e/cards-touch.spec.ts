import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import logic from '../games/klondike/index';
import { SEED, arrived, launches, seedWithColumnMove, settled, solutionFor, sourceOfMove, watchLaunches } from './cards';
import { createProfile, uniqueName } from './helpers';
import { sourceCard } from '../games/klondike/rules';

/**
 * Real touch input through the DevTools protocol (Input.dispatchTouchEvent), with the finger slipping the way a thumb
 * does: a tap that travels 7-8 px still taps, a 9 px slide does not drop the card on the neighbouring column, a deliberate
 * drag still drops. Mobile project, 390 x 844.
 */
test.use({ hasTouch: true });

type Pt = { x: number; y: number };

async function finger(page: Page, from: Pt, to: Pt, opts: { steps?: number; holdMs?: number } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const steps = opts.steps ?? 3;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  if (opts.holdMs) await page.waitForTimeout(opts.holdMs);
  // the moves and the lift go out together, in order: a tap must last under 350 ms between press and release, and a round trip
  // for each of them (a busy machine makes those long) would turn a tap into a long press
  const rest: Promise<unknown>[] = [];
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    rest.push(cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f }] }));
  }
  rest.push(cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }));
  await Promise.all(rest);
  await cdp.detach();
}

async function open(page: Page, seed = SEED) {
  await createProfile(page, uniqueName('Tt'));
  await page.goto(`/play/klondike?seed=${seed}&v=draw1`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await expect(page.getByTestId('kl-status')).toContainText('Stock 24 · Waste 0');
  await page.waitForTimeout(1300); // the deal-in
}

test('a thumb that slides 7 to 8 px on the stock still draws', async ({ page }) => {
  await open(page);
  const b = (await page.getByTestId('slot-stock').boundingBox())!;
  const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await finger(page, c, { x: c.x + 5, y: c.y + 6 }); // 7.8 px
  await expect(page.getByTestId('kl-status')).toContainText('Stock 23 · Waste 1');
  await arrived(page.getByTestId('kl-board')); // a second tap while the first card still flies is ignored (a double tap is one draw)
  await finger(page, c, { x: c.x + 30, y: c.y + 4 }); // the stock cannot be lifted: any slide that ends on it is a tap
  await expect(page.getByTestId('kl-status')).toContainText('Stock 22 · Waste 2');
});

test('the same slide on a card still taps it', async ({ page }) => {
  await open(page);
  const { p, plan } = solutionFor('draw1', SEED);
  const code = sourceCard(logic.initialState(p), sourceOfMove(logic.initialState(p), plan[0]!));
  const box = await settled(page.getByTestId(`card-${code}`));
  const from = { x: box.x + 12, y: box.y + 12 };
  await finger(page, from, { x: from.x + 3, y: from.y + 8 }); // past the 4 px mouse threshold, under the 10 px finger one: 8.5 px
  await expect(page.getByTestId('kl-moves')).toHaveText('1');
  await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', /^f\d$/);
});

test('a card lifted and let go within 14 px and 350 ms is a tap too (it flies home first, then the tap is played)', async ({ page }) => {
  await open(page);
  const { p, plan } = solutionFor('draw1', SEED);
  const code = sourceCard(logic.initialState(p), sourceOfMove(logic.initialState(p), plan[0]!));
  const box = await settled(page.getByTestId(`card-${code}`));
  const from = { x: box.x + 12, y: box.y + 12 };
  await finger(page, from, { x: from.x + 6, y: from.y + 11 }); // 12.5 px: lifted (past 10), still a tap
  await expect(page.getByTestId('kl-moves')).toHaveText('1');
  await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', /^f\d$/);
});

test('a slow 22 px slide toward the neighbouring column does not move the card there', async ({ page }) => {
  const { seed, move } = seedWithColumnMove('draw1');
  await open(page, seed);
  const code = move.code;
  const src = await settled(page.getByTestId(`card-${code}`));
  const dstTop = page.getByTestId(`slot-t${move.to}`);
  const dst = (await dstTop.boundingBox())!;
  const dir = dst.x > src.x ? 1 : -1;
  const from = { x: src.x + src.width / 2, y: src.y + 12 };
  await finger(page, from, { x: from.x + dir * 22, y: from.y }, { holdMs: 420, steps: 6 });
  await page.waitForTimeout(400);
  await expect(page.getByTestId('kl-moves')).toHaveText('0');
  await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', `t${move.src.col}`);
});

test('a deliberate drag with a finger still drops the card on the column', async ({ page }) => {
  const { seed, move } = seedWithColumnMove('draw1');
  await open(page, seed);
  const code = move.code;
  const src = await settled(page.getByTestId(`card-${code}`));
  const colTop = (await dstColumnTop(page, seed, move.to))!;
  const from = { x: src.x + src.width / 2, y: src.y + 12 };
  await finger(page, from, { x: colTop.x + src.width / 2, y: colTop.y + src.height / 2 }, { steps: 12 });
  await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', `t${move.to}`);
});

/** The top card of a column (or its empty place) on the dealt table. */
async function dstColumnTop(page: Page, seed: number, col: number) {
  const s = logic.initialState(logic.generate(seed, 'draw1'));
  const cards = s.tab[col]!;
  const loc = cards.length ? page.getByTestId(`card-${cards[cards.length - 1]}`) : page.getByTestId(`slot-t${col}`);
  return settled(loc);
}

test('after the deal-in, a drag let go on nothing goes home with no delay (no stale deal delay)', async ({ page }) => {
  await open(page);
  const top = await page.evaluate(() => {
    const els = [...document.querySelectorAll('[data-pile="t6"]')] as HTMLElement[];
    els.sort((a, b) => Number(b.dataset.idx) - Number(a.dataset.idx));
    return els[0]!.dataset.id!;
  });
  const loc = page.getByTestId(`card-${top}`);
  const home = await settled(loc);
  const from = { x: home.x + 12, y: home.y + 12 };
  await watchLaunches(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x, y: from.y + 40 * i }] });
  await page.waitForTimeout(450); // not a tap: held and far (a slower machine only holds it longer)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => Math.abs(((await loc.boundingBox())!.y) - home.y), { timeout: 8000, intervals: [30] }).toBeLessThan(2);
  // and it left at once: the flight home was created with no delay (read from the animation, not timed on the wall clock)
  const runs = (await launches(page))[top]!;
  expect(runs, 'the card flew home').toBeDefined();
  expect(Math.max(...runs), 'no leftover delay from the deal-in').toBe(0);
  await cdp.detach();
});

for (const rest of [
  { name: 'the felt', x: 195, y: 700 },
  { name: 'the header', x: 150, y: 25 },
  { name: 'the button bar', x: 195, y: 790 },
]) {
  test(`a finger resting on ${rest.name} does not stop a second finger from tapping the stock`, async ({ page }) => {
    await open(page);
    const cdp = await page.context().newCDPSession(page);
    const b = (await page.getByTestId('slot-stock').boundingBox())!;
    const tap = { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
    const held = { x: rest.x, y: rest.y, id: 5 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [held] });
    // a second finger: not the primary pointer, and still a tap (pressed and lifted together: under 350 ms however busy the machine is)
    await Promise.all([
      cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [held, { ...tap, id: 6 }] }),
      cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ ...tap, id: 6 }] }), // the second finger lifts: that is the tap
    ]);
    await expect(page.getByTestId('kl-status')).toContainText('Stock 23 · Waste 1');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [held] });
    // and the resting finger leaving does not leave the table stuck either
    await arrived(page.getByTestId('kl-board'));
    await Promise.all([cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...tap, id: 7 }] }), cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })]);
    await expect(page.getByTestId('kl-status')).toContainText('Stock 22 · Waste 2');
    await cdp.detach();
  });
}
