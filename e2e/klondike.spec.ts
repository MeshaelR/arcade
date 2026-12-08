import { expect, test } from './fixtures';
import type { Locator, Page } from '@playwright/test';
import { SCAN_BUDGET } from '../games/klondike/deals';
import logic from '../games/klondike/index';
import { K, allFaceUp, mvA, mvB, mvKind, mvN, options, play, sourceCard, suitOf } from '../games/klondike/rules';
import type { Dest, KState, Source } from '../games/klondike/rules';
import { solve } from '../games/klondike/solver';
import { createProfile, saveOnServer, uniqueName } from './helpers';

// Deal 353 of the Draw 1 list has one of the shortest known solutions (118 moves). The test derives that
// solution with the game's own solver and plays it through the real UI: taps (with the tap-again cycle for
// moves that are not a card's first choice) and, now and then, a mouse drag.
const SEED = 10160;
const solutionFor = (variant: string, seed: number) => {
  const p = logic.generate(seed, variant);
  return { p, plan: solve(logic.initialState(p), p.draw, SCAN_BUDGET).plan };
};

function sourceOfMove(s: KState, m: number): Source {
  switch (mvKind(m)) {
    case K.W2T:
    case K.W2F:
      return { k: 'w' };
    case K.T2F:
      return { k: 't', col: mvA(m), idx: s.tab[mvA(m)]!.length - 1 };
    case K.T2T:
      return { k: 't', col: mvA(m), idx: s.tab[mvA(m)]!.length - mvN(m) };
    default:
      throw new Error(`unexpected move ${m}`);
  }
}
function destOfMove(m: number): Dest {
  return mvKind(m) === K.W2F || mvKind(m) === K.T2F ? { k: 'f' } : { k: 't', col: mvB(m) };
}
const same = (a: Dest, b: Dest) => a.k === b.k && (a.k === 'f' || a.col === (b as { col: number }).col);

// Touch input throughout: a tap commits on the click that follows it, and that click must not reach the completion sheet.
test.use({ hasTouch: true });

const TOP_LEFT = { position: { x: 8, y: 8 } }; // the strip of a card that is never covered

async function tapCard(page: Page, code: number) {
  await page.getByTestId(`card-${code}`).tap(TOP_LEFT);
}

/** A box that has stopped moving (cards slide for 200 ms after every move). */
async function settled(loc: Locator) {
  let prev = await loc.boundingBox();
  for (let i = 0; i < 20; i++) {
    await loc.page().waitForTimeout(70);
    const now = await loc.boundingBox();
    if (prev && now && prev.x === now.x && prev.y === now.y) return now;
    prev = now;
  }
  throw new Error('card never settled');
}

async function dragCard(page: Page, s: KState, src: Source, dest: Dest) {
  const code = sourceCard(s, src);
  const box = await settled(page.getByTestId(`card-${code}`));
  let target;
  if (dest.k === 'f') target = await settled(page.locator(`[data-slot="f${suitOf(code)}"]`));
  else {
    const col = s.tab[dest.col]!;
    target = await settled(col.length ? page.getByTestId(`card-${col[col.length - 1]}`) : page.locator(`[data-slot="t${dest.col}"]`));
  }
  const sx = box.x + 8;
  const sy = box.y + 8;
  // put the dragged card's centre on the target's centre
  const ex = target!.x + target!.width / 2 - (box.width / 2 - 8);
  const ey = target!.y + target!.height / 2 - (box.height / 2 - 8);
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + (ex - sx) / 3, sy + (ey - sy) / 3, { steps: 4 });
  await page.mouse.move(ex, ey, { steps: 6 });
  await page.mouse.up();
}

/** Where every card is and whether it is face up: enough to tell that a reload restored the same table. */
const table = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-code]')).map((e) => {
      const r = e.getBoundingClientRect();
      return `${e.getAttribute('data-code')}:${Math.round(r.x)},${Math.round(r.y)}${e.classList.contains('up') ? 'u' : 'd'}`;
    }),
  );

/** Make one solver move through the UI; returns how it was done. */
async function exec(page: Page, s: KState, m: number, how: 'tap' | 'drag'): Promise<'draw' | 'tap' | 'cycle' | 'drag'> {
  const kind = mvKind(m);
  if (kind === K.DRAW || kind === K.RECYCLE) {
    await page.getByTestId('stock').tap();
    return 'draw';
  }
  const src = sourceOfMove(s, m);
  const dest = destOfMove(m);
  if (how === 'drag') {
    await dragCard(page, s, src, dest);
    return 'drag';
  }
  const i = options(s, src).findIndex((o) => same(o.dest, dest));
  expect(i, 'the solver move is one of the card\'s legal destinations').toBeGreaterThanOrEqual(0);
  const code = sourceCard(s, src);
  for (let k = 0; k <= i; k++) await tapCard(page, code);
  return i === 0 ? 'tap' : 'cycle';
}

test('plays a Draw 1 deal to the completion sheet by tapping and dragging; a reload mid-game restores the table', async ({ page }) => {
  test.setTimeout(240_000);
  await createProfile(page, uniqueName('Kl'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await expect(page.getByTestId('kl-moves')).toHaveText('0');
  await expect(page.getByText('Every deal is winnable')).toBeVisible();

  const { p, plan } = solutionFor('draw1', SEED);
  expect(plan.length).toBeGreaterThan(50);
  let st = logic.initialState(p);
  const did = { draw: 0, tap: 0, cycle: 0, drag: 0 };
  let nonDraw = 0;
  for (let n = 0; n < plan.length; n++) {
    const m = plan[n]!;
    const isDraw = mvKind(m) === K.DRAW || mvKind(m) === K.RECYCLE;
    if (!isDraw) nonDraw++;
    const how = !isDraw && nonDraw % 9 === 0 ? 'drag' : 'tap';
    did[await exec(page, st, m, how)]++;
    st = play(st, m, p.draw)!;
    if (n < plan.length - 1) await expect(page.getByTestId('kl-moves')).toHaveText(String(st.moves));
    if (n === 24) {
      // a reload in the middle of the game: same moves, same table
      await page.waitForTimeout(600);
      const before = await table(page);
      await page.reload();
      await expect(page.getByTestId('kl-board')).toBeVisible();
      await expect(page.getByTestId('kl-moves')).toHaveText(String(st.moves));
      await page.waitForTimeout(600);
      expect(await table(page)).toEqual(before);
    }
  }
  expect(isDone(st)).toBe(true);
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  await page.waitForTimeout(800); // the click that follows the winning tap must not close the sheet
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  await expect(page.getByTestId('done-time')).toBeVisible();
  await expect(page.getByTestId('done-sheet')).toContainText(String(plan.length));
  expect(did.drag).toBeGreaterThan(3);
  expect(did.tap).toBeGreaterThan(10);
  expect(did.draw).toBeGreaterThan(0);
  // the finished game is read-only
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('kl-undo')).toBeDisabled();
  await expect(page.getByTestId('kl-finish')).toBeDisabled();
});

const isDone = (s: KState) => s.found.every((f) => f === 13);

test('Hint points at a move and counts; Finish plays out a position with every card face up', async ({ page }) => {
  test.setTimeout(120_000);
  const id = await createProfile(page, uniqueName('Kf'));
  const { p, plan } = solutionFor('draw1', SEED);
  let st = logic.initialState(p);
  let i = 0;
  while (!allFaceUp(st)) st = play(st, plan[i++]!, p.draw)!;
  expect(isDone(st)).toBe(false);
  const key = `klondike:random:draw1:${SEED}`;
  const put = await page.request.put(`/api/progress/${encodeURIComponent(key)}`, {
    data: { player: id, updatedAt: new Date().toISOString(), payload: { state: st, elapsedMs: 90_000, done: false, genVersion: logic.genVersion, variant: 'draw1', seed: SEED } },
  });
  expect(put.status()).toBe(200);
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-moves')).toHaveText(String(st.moves));
  await expect(page.getByTestId('kl-finish')).toBeEnabled();

  await page.getByTestId('kl-hint').click();
  await expect(page.locator('.card.hl, .stock-hit .ring')).not.toHaveCount(0);
  await page.getByTestId('kl-finish').click();
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  await expect(page.getByTestId('done-sheet')).toContainText(/Hints\s*1/);
  await expect.poll(async () => (await saveOnServer(page, id, key))?.done).toBe(true);
});

test('Undo takes a move back (and counts as one), and keyboard shortcuts work', async ({ page }) => {
  test.setTimeout(60_000);
  await createProfile(page, uniqueName('Ku'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-moves')).toHaveText('0');
  await expect(page.getByTestId('kl-undo')).toBeDisabled();
  await page.getByTestId('kl-draw').click();
  await expect(page.getByTestId('kl-moves')).toHaveText('1');
  await page.keyboard.press('d');
  await expect(page.getByTestId('kl-moves')).toHaveText('2');
  await page.keyboard.press('u');
  await expect(page.getByTestId('kl-moves')).toHaveText('3'); // undo counts as a move
  await page.getByTestId('kl-undo').click();
  await expect(page.getByTestId('kl-moves')).toHaveText('4');
  await expect(page.getByTestId('kl-undo')).toBeDisabled();
  await expect(page.getByText('Stock 24 · Waste 0')).toBeVisible();
});

test('Draw 3 fans the waste, and its first moves play through the UI', async ({ page }) => {
  test.setTimeout(120_000);
  await createProfile(page, uniqueName('K3'));
  const { p, plan } = solutionFor('draw3', SEED);
  await page.goto(`/play/klondike?seed=${SEED}&v=draw3`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  let st = logic.initialState(p);
  let fanned = false;
  for (let n = 0; n < Math.min(plan.length, 30); n++) {
    const m = plan[n]!;
    await exec(page, st, m, 'tap');
    st = play(st, m, p.draw)!;
    await expect(page.getByTestId('kl-moves')).toHaveText(String(st.moves));
    if (!fanned && st.waste.length >= 3) {
      const xs = [];
      for (const c of st.waste.slice(-3)) xs.push((await page.getByTestId(`card-${c}`).boundingBox())!.x);
      expect(xs[0]!).toBeLessThan(xs[1]!);
      expect(xs[1]!).toBeLessThan(xs[2]!);
      fanned = true;
    }
  }
  expect(fanned).toBe(true);
});

/** An extreme but well-formed save: 6 face-down cards under a king-to-ace run in column 1, everything else in the stock. */
function tallState(): { state: KState; column: number[] } {
  // K spades, Q hearts, J clubs, 10 diamonds, 9 spades, 8 hearts, 7 clubs, 6 diamonds, 5 spades, 4 hearts, 3 clubs, 2 diamonds, A spades
  const run = [12, 24, 36, 48, 8, 20, 32, 44, 4, 16, 28, 40, 0];
  const hidden = [1, 2, 3, 5, 6, 7];
  const column = [...hidden, ...run];
  const stock = Array.from({ length: 52 }, (_, i) => i).filter((c) => !column.includes(c));
  return { state: { tab: [column, [], [], [], [], [], []], down: [6, 0, 0, 0, 0, 0, 0], found: [0, 0, 0, 0], stock, waste: [], moves: 0, hints: 0, undo: [] }, column };
}

test('the tallest column fits phone screens without scrolling (360x640, 390x844, 430x932)', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Kv'));
  const { state, column } = tallState();
  const p = logic.generate(SEED, 'draw1');
  expect(logic.validate!(p, state)).toBe(true);
  const put = await page.request.put(`/api/progress/${encodeURIComponent(`klondike:random:draw1:${SEED}`)}`, {
    data: { player: id, updatedAt: new Date().toISOString(), payload: { state, elapsedMs: 5000, done: false, genVersion: logic.genVersion, variant: 'draw1', seed: SEED } },
  });
  expect(put.status()).toBe(200);
  for (const [w, h] of [[360, 640], [390, 844], [430, 932]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
    await expect(page.getByTestId('kl-board')).toBeVisible();
    await expect(page.getByTestId(`card-${column[18]}`)).toBeVisible();
    await page.waitForTimeout(1700); // the deal-in animation
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    expect(m.sw, `${w}x${h} horizontal scroll`).toBeLessThanOrEqual(m.iw);
    const board = (await page.getByTestId('kl-board').boundingBox())!;
    const ys: number[] = [];
    for (const c of column) {
      const b = (await page.getByTestId(`card-${c}`).boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(w);
      expect(b.y).toBeGreaterThanOrEqual(board.y - 0.5);
      expect(b.y + b.height, `${w}x${h}: the last card ends inside the board`).toBeLessThanOrEqual(board.y + board.height + 0.5);
      ys.push(b.y);
    }
    for (let i = 7; i < 18; i++) expect(ys[i + 1]! - ys[i]!, `${w}x${h}: face-up strip`).toBeGreaterThanOrEqual(13.5);
    for (const t of ['kl-undo', 'kl-hint', 'kl-draw', 'kl-finish']) {
      const b = (await page.getByTestId(t).boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.y + b.height).toBeLessThanOrEqual(h);
    }
    if (w === 390) {
      // the card on top can still be tapped: A of spades has nowhere to go but the foundation
      await tapCard(page, 0);
      await expect(page.getByTestId('kl-moves')).toHaveText('1');
      await page.getByTestId('kl-undo').click();
      await expect(page.getByTestId('kl-moves')).toHaveText('2');
    }
  }
});

test('desktop: mouse and physical keyboard play it', async ({ browser }) => {
  test.setTimeout(60_000);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await createProfile(page, uniqueName('Kd'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await page.getByTestId('stock').click();
  await expect(page.getByTestId('kl-moves')).toHaveText('1');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('kl-moves')).toHaveText('2');
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('kl-moves')).toHaveText('3');
  await page.keyboard.press('h');
  await expect(page.locator('.card.hl, .stock-hit .ring')).not.toHaveCount(0);
  await page.keyboard.press('u'); // back to the dealt table
  await expect(page.getByTestId('kl-moves')).toHaveText('4');
  const { p, plan } = solutionFor('draw1', SEED);
  // the solution's first move is an ace from a column to its foundation: key 1..7 taps the top card of that column
  expect(mvKind(plan[0]!)).toBe(K.T2F);
  const col = mvA(plan[0]!);
  expect(sourceCard(logic.initialState(p), sourceOfMove(logic.initialState(p), plan[0]!))).toBeGreaterThanOrEqual(0);
  await page.keyboard.press(String(col + 1));
  await expect(page.getByTestId('kl-moves')).toHaveText('5');
  await expect(page.locator('.card.found')).toHaveCount(1);
  await ctx.close();
});

test('a thumb that slips 12 px on a card still taps it; Shift+digit works on any keyboard layout', async ({ page }) => {
  test.setTimeout(60_000);
  await createProfile(page, uniqueName('Ks'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await page.waitForTimeout(1700);
  const { p, plan } = solutionFor('draw1', SEED);
  const st = logic.initialState(p);
  const code = sourceCard(st, sourceOfMove(st, plan[0]!));
  const box = (await page.getByTestId(`card-${code}`).boundingBox())!;
  const x = box.x + 10;
  const y = box.y + 10;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 4, y: y + 6 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 6, y: y + 11 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.getByTestId('kl-moves')).toHaveText('1');
  await expect(page.getByTestId('kl-status')).toContainText('1 move');
  await expect(page.getByTestId('kl-status')).not.toContainText('1 moves');
  await page.getByTestId('kl-undo').click();
  await expect(page.getByTestId('kl-moves')).toHaveText('2');
  // a Canadian-French Shift+2 produces "é"; only the physical key says which column was meant
  const col = mvA(plan[0]!);
  await page.evaluate((c) => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'É', code: `Digit${c + 1}`, shiftKey: true })), col);
  await expect(page.getByTestId('kl-moves')).toHaveText('3');
});
