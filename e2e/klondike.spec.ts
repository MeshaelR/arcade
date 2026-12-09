import { expect, test } from './fixtures';
import { K, allFaceUp, initialKState, mvA, mvKind, options, play, sourceCard } from '../games/klondike/rules';
import { dealFrom } from '../games/klondike/deal';
import { SCAN_BUDGET } from '../games/klondike/deals';
import { HintPlanner } from '../games/klondike/hint';
import { solve } from '../games/klondike/solver';
import type { KState } from '../games/klondike/rules';
import logic from '../games/klondike/index';
import {
  SEED,
  centreOf,
  destOfMove,
  dragCard,
  arrived,
  dragTo,
  drawStock as stockTap,
  pileOf,
  putKlondikeSave,
  sameDest,
  seedWithColumnMove,
  settled,
  solutionFor,
  sourceOfMove,
  tableSnapshot,
  tapCard as cardTap,
  tapTwice,
  freshProfile,
  gapIn,
  shakes,
  timedCase,
  watchShakes,
} from './cards';
import { createProfile, saveOnServer, uniqueName } from './helpers';
import type { Page } from '@playwright/test';

// Touch input throughout: taps are touches, and a tap acts on release (so the sheet a winning tap opens must survive the click).
test.use({ hasTouch: true });

const isDone = (s: KState) => s.found.every((f) => f === 13);
const moves = (page: Page) => page.getByTestId('kl-moves');

/** The game ignores a second stock tap while the cards of the first are still flying (a double tap is one draw). */
const calm = (page: Page) => arrived(page.getByTestId('kl-board'));
async function drawStock(page: Page, how: 'tap' | 'click' = 'tap') {
  await calm(page);
  await stockTap(page, how);
}
/**
 * ... and a tap in the place a move was played from is held for 450 ms when the card now under it had not been seen (a card
 * turned up, the next waste card), 300 ms otherwise (the tail of a double tap on the card above it). The tests tap the next
 * card at the very same corner, so they wait the longer window out; a player's next card is almost never in the same place.
 */
const FRESH_MS = 480;
let flippedAt = 0;
async function tapCard(page: Page, code: number) {
  const wait = FRESH_MS - (Date.now() - flippedAt);
  if (wait > 0) await page.waitForTimeout(wait);
  await cardTap(page, code);
}

/** Make one solver move through the UI; returns how it was done. */
async function exec(page: Page, s: KState, m: number, how: 'tap' | 'drag'): Promise<'draw' | 'tap' | 'cycle' | 'drag'> {
  const kind = mvKind(m);
  if (kind === K.DRAW || kind === K.RECYCLE) {
    await drawStock(page);
    return 'draw';
  }
  const src = sourceOfMove(s, m);
  const dest = destOfMove(m);
  if (how === 'drag') {
    await dragCard(page, s, src, dest);
    flippedAt = Date.now();
    return 'drag';
  }
  const i = options(s, src).findIndex((o) => sameDest(o.dest, dest));
  expect(i, "the solver move is one of the card's legal destinations").toBeGreaterThanOrEqual(0);
  const code = sourceCard(s, src);
  for (let k = 0; k <= i; k++) await tapCard(page, code);
  flippedAt = Date.now();
  return i === 0 ? 'tap' : 'cycle';
}

test('plays a Draw 1 deal to the completion sheet by tapping and dragging; a reload mid-game restores the table', async ({ page }) => {
  test.setTimeout(240_000);
  await createProfile(page, uniqueName('Kl'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await expect(moves(page)).toHaveText('0');
  await expect(page.getByTestId('kl-status')).toContainText('Stock 24 · Waste 0');
  // "Every deal is winnable" is in the game's info text, not in the status line
  await expect(page.getByTestId('kl-status')).not.toContainText('winnable');
  await expect(page.getByText('Every deal is winnable')).toHaveCount(0);
  await page.getByTestId('shell-info').click();
  await expect(page.getByTestId('info-sheet')).toContainText('Every deal here can be won');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('info-sheet')).toBeHidden();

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
    if (n < plan.length - 1) await expect(moves(page)).toHaveText(String(st.moves));
    if (n === 24) {
      // a reload in the middle of the game: same moves, same table, at rest at once (no deal-in, no gliding)
      await page.waitForTimeout(600);
      const before = await tableSnapshot(page);
      await page.reload();
      await expect(page.getByTestId('kl-board')).toBeVisible();
      await expect(moves(page)).toHaveText(String(st.moves));
      await page.waitForTimeout(300);
      expect(await tableSnapshot(page)).toEqual(before);
    }
  }
  expect(isDone(st)).toBe(true);
  // the cards celebrate first (about 2.6 s), then the shell's sheet
  await expect(page.getByTestId('done-sheet')).toBeVisible({ timeout: 15_000 });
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
  await expect(page.getByTestId('kl-restart')).toBeDisabled();
  await expect(page.getByTestId('kl-finish')).toHaveCount(0);
  // and reopening it shows the finished table at once: every card on a foundation, no celebration running
  await page.reload();
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await expect(page.locator('[data-pile^="f"]')).toHaveCount(52);
  await page.waitForTimeout(300);
  await expect(page.getByTestId('kl-board')).not.toHaveClass(/celebrating/);
  await expect(page.getByTestId('kl-restart')).toBeDisabled();
});

test('Hint points at a move and counts; Auto-finish plays out a position with every card face up', async ({ page }) => {
  test.setTimeout(150_000);
  const id = await createProfile(page, uniqueName('Kf'));
  const { p, plan } = solutionFor('draw1', SEED);
  let st = logic.initialState(p);
  let i = 0;
  while (!allFaceUp(st)) st = play(st, plan[i++]!, p.draw)!;
  expect(isDone(st)).toBe(false);
  const key = await putKlondikeSave(page, id, 'draw1', SEED, st, 90_000);
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(moves(page)).toHaveText(String(st.moves));
  // the solver confirms the win: a prominent button floats over the table, and the bar carries one too
  await expect(page.getByTestId('kl-autofinish')).toBeVisible();
  await expect(page.getByTestId('kl-finish')).toBeEnabled();

  await page.getByTestId('kl-hint').click();
  await expect(page.locator('.hl')).not.toHaveCount(0);
  await page.getByTestId('kl-autofinish').click();
  // input is locked while it plays
  await expect(page.getByTestId('kl-undo')).toBeDisabled();
  await expect(page.getByTestId('done-sheet')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('done-sheet')).toContainText(/Hints\s*1/);
  await expect.poll(async () => (await saveOnServer(page, id, key))?.done).toBe(true);
});

test('there is no Auto-finish while a column still has a face-down card', async ({ page }) => {
  await createProfile(page, uniqueName('Kn'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await page.waitForTimeout(1200);
  await expect(page.getByTestId('kl-autofinish')).toHaveCount(0);
  await expect(page.getByTestId('kl-finish')).toHaveCount(0);
});

test('a new game deals in from the stock, card by card; a game in progress opens at rest', async ({ page }) => {
  await createProfile(page, uniqueName('Kde'));
  const { p } = solutionFor('draw1', SEED);
  const st0 = logic.initialState(p);
  const last = st0.tab[6]![6]!; // the last card dealt, turned up
  const first = st0.tab[0]![0]!;
  // sample the last card's x on every frame from the moment the page starts
  await page.addInitScript((id) => {
    const w = window as unknown as { __xs: number[] };
    w.__xs = [];
    const tick = () => {
      const el = document.querySelector(`[data-id="${id}"]`);
      if (el) w.__xs.push(Math.round(el.getBoundingClientRect().x));
      if (performance.now() < 3000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, last);
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  const stockX = (await page.getByTestId('slot-stock').boundingBox())!.x;
  await page.waitForTimeout(2000);
  const xs = await page.evaluate(() => (window as unknown as { __xs: number[] }).__xs);
  expect(xs.length).toBeGreaterThan(10);
  expect(Math.abs(xs[0]! - stockX), 'it starts on the stock').toBeLessThan(4);
  const endX = xs.at(-1)!;
  expect(endX).toBeGreaterThan(stockX + 100);
  // it flies: there are frames in between, not a jump
  expect(xs.filter((x) => x > stockX + 8 && x < endX - 8).length).toBeGreaterThanOrEqual(2);
  // the last card of each column is face up, the rest face down
  await expect(page.getByTestId(`card-${last}`)).toHaveAttribute('data-up', '1');
  await expect(page.getByTestId(`card-${first}`)).toHaveAttribute('data-up', '1');
  await expect(page.getByTestId(`card-${st0.tab[6]![5]!}`)).toHaveAttribute('data-up', '0');
  // a game in progress is at rest the moment it is open
  await drawStock(page);
  await expect(moves(page)).toHaveText('1');
  await page.waitForTimeout(300);
  const before = await tableSnapshot(page);
  await page.reload();
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await expect(moves(page)).toHaveText('1');
  expect(await tableSnapshot(page)).toEqual(before);
});

test('Undo takes a move back (and counts as one), and keyboard shortcuts work', async ({ page }) => {
  test.setTimeout(60_000);
  await createProfile(page, uniqueName('Ku'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(moves(page)).toHaveText('0');
  await expect(page.getByTestId('kl-undo')).toBeDisabled();
  await page.waitForTimeout(1100); // the deal-in
  await drawStock(page);
  await expect(moves(page)).toHaveText('1');
  await calm(page);
  await page.keyboard.press('d');
  await expect(moves(page)).toHaveText('2');
  await page.keyboard.press('u');
  await expect(moves(page)).toHaveText('3'); // undo counts as a move
  await page.getByTestId('kl-undo').click();
  await expect(moves(page)).toHaveText('4');
  await expect(page.getByTestId('kl-undo')).toBeDisabled();
  await expect(page.getByTestId('kl-status')).toContainText('Stock 24 · Waste 0');
});

test('tapping the stock draws a card onto the waste, face up; an empty stock turns the waste back over', async ({ page }) => {
  test.setTimeout(60_000);
  await createProfile(page, uniqueName('Ks'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await page.waitForTimeout(1100);
  const { p } = solutionFor('draw1', SEED);
  const top = p.stock.at(-1)!;
  await expect(page.getByTestId(`card-${top}`)).toHaveAttribute('data-pile', 'stock');
  await expect(page.getByTestId(`card-${top}`)).toHaveAttribute('data-up', '0');
  await expect(page.getByTestId('badge-stock')).toHaveText('24');
  await drawStock(page);
  await expect(moves(page)).toHaveText('1');
  await expect(page.getByTestId(`card-${top}`)).toHaveAttribute('data-pile', 'waste');
  await expect(page.getByTestId(`card-${top}`)).toHaveAttribute('data-up', '1');
  await expect(page.getByTestId(`card-${top}`)).toHaveAttribute('data-card', /^\d+-\d$/);
  // draw the other 23, then one more turns the waste over
  for (let k = 0; k < 23; k++) await drawStock(page);
  await expect(page.getByTestId('kl-status')).toContainText('Stock 0 · Waste 24');
  await drawStock(page);
  await expect(page.getByTestId('kl-status')).toContainText('Stock 24 · Waste 0');
  await expect(page.getByTestId(`card-${top}`)).toHaveAttribute('data-pile', 'stock');
  await expect(page.getByTestId(`card-${top}`)).toHaveAttribute('data-up', '0');
});

test('Draw 3 fans the waste, and its first moves play through the UI', async ({ page }) => {
  test.setTimeout(120_000);
  await createProfile(page, uniqueName('K3'));
  const { p, plan } = solutionFor('draw3', SEED);
  await page.goto(`/play/klondike?seed=${SEED}&v=draw3`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await page.waitForTimeout(1100);
  let st = logic.initialState(p);
  let fanned = false;
  for (let n = 0; n < Math.min(plan.length, 30); n++) {
    const m = plan[n]!;
    await exec(page, st, m, 'tap');
    st = play(st, m, p.draw)!;
    await expect(moves(page)).toHaveText(String(st.moves));
    if (!fanned && st.waste.length >= 3) {
      await page.waitForTimeout(500);
      const xs = [];
      for (const c of st.waste.slice(-3)) xs.push((await settled(page.getByTestId(`card-${c}`))).x);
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
  test.setTimeout(90_000);
  const id = await createProfile(page, uniqueName('Kv'));
  const { state, column } = tallState();
  const p = logic.generate(SEED, 'draw1');
  expect(logic.validate!(p, state)).toBe(true);
  await putKlondikeSave(page, id, 'draw1', SEED, state);
  for (const [w, h] of [[360, 640], [390, 844], [430, 932]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
    await expect(page.getByTestId('kl-board')).toBeVisible();
    await expect(page.getByTestId(`card-${column[18]}`)).toBeVisible();
    await page.waitForTimeout(1300); // the deal-in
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
    for (const t of ['kl-undo', 'kl-hint', 'kl-restart']) {
      const b = (await page.getByTestId(t).boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.y + b.height).toBeLessThanOrEqual(h);
    }
    if (w === 390) {
      // the card on top can still be tapped: A of spades has nowhere to go but the foundation
      await tapCard(page, 0);
      await expect(moves(page)).toHaveText('1');
      await page.getByTestId('kl-undo').click();
      await expect(moves(page)).toHaveText('2');
    }
  }
});

test('a thumb that slips 12 px on a card still taps it ("1 move"); Shift+digit works on any keyboard layout', async ({ page }) => {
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
  // a finger that lands, lifts the card (past 10 px) and comes back within 14 px of where it began, quickly: a tap, not a drop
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
  await expect(page.getByTestId('kl-status')).toContainText('2 moves');
  // a Canadian-French Shift+2 produces "é"; only the physical key says which column was meant
  const col = mvA(plan[0]!);
  await page.evaluate((c) => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'É', code: `Digit${c + 1}`, shiftKey: true })), col);
  await expect(page.getByTestId('kl-moves')).toHaveText('3');
  expect(await pileOf(page, code)).toMatch(/^f/);
});

test('desktop: mouse and physical keyboard play it', async ({ browser }) => {
  test.setTimeout(60_000);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await createProfile(page, uniqueName('Kd'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await page.waitForTimeout(1100);
  await drawStock(page, 'click');
  await expect(moves(page)).toHaveText('1');
  await calm(page);
  await page.keyboard.press('Space');
  await expect(moves(page)).toHaveText('2');
  await page.keyboard.press('Control+z');
  await expect(moves(page)).toHaveText('3');
  await page.keyboard.press('h');
  await expect(page.locator('.hl')).not.toHaveCount(0);
  await page.keyboard.press('u'); // back to the dealt table
  await expect(moves(page)).toHaveText('4');
  const { p, plan } = solutionFor('draw1', SEED);
  // the solution's first move is an ace from a column to its foundation: key 1..7 taps the top card of that column
  expect(mvKind(plan[0]!)).toBe(K.T2F);
  const col = sourceOfMove(logic.initialState(p), plan[0]!);
  expect(sourceCard(logic.initialState(p), col)).toBeGreaterThanOrEqual(0);
  await page.keyboard.press(String((col as { col: number }).col + 1));
  await expect(moves(page)).toHaveText('5');
  await expect(page.locator('[data-pile^="f"]')).toHaveCount(1);
  await ctx.close();
});

// ---- the engine's own behaviour, through a real mouse -----------------------------------------------------

test('a mouse drag lands a card on a legal column, and under the column too', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Kg'));
  const { seed, state, move } = seedWithColumnMove();
  await putKlondikeSave(page, id, 'draw1', seed, { ...state, moves: 0 }); // untouched: it deals in
  await page.goto(`/play/klondike?seed=${seed}&v=draw1`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await page.waitForTimeout(1300);
  const dest = state.tab[move.to]!;
  const target = await centreOf(page.getByTestId(`card-${dest[dest.length - 1]}`));
  await dragTo(page, move.code, target.x, target.y);
  await expect(moves(page)).toHaveText('1');
  await expect(page.getByTestId(`card-${move.code}`)).toHaveAttribute('data-pile', `t${move.to}`);
  // it glides to its place and rests there, face up, below the card it was put on
  const box = await settled(page.getByTestId(`card-${move.code}`));
  const under = await settled(page.getByTestId(`card-${dest[dest.length - 1]}`));
  expect(box.y).toBeGreaterThan(under.y);
  expect(Math.abs(box.x - under.x)).toBeLessThan(2);

  // the same move dropped far below the column (the whole strip down to the bottom is the zone)
  await page.getByTestId('kl-undo').click();
  await expect(moves(page)).toHaveText('2');
  await page.waitForTimeout(400);
  const board = (await page.getByTestId('kl-board').boundingBox())!;
  const underX = (await centreOf(page.getByTestId(`slot-t${move.to}`))).x;
  await dragTo(page, move.code, underX, board.y + board.height - 30);
  await expect(moves(page)).toHaveText('3');
  await expect(page.getByTestId(`card-${move.code}`)).toHaveAttribute('data-pile', `t${move.to}`);
});

test('a drag to an illegal place sends the card home and changes nothing', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Ki'));
  const { seed, state, move } = seedWithColumnMove();
  await putKlondikeSave(page, id, 'draw1', seed, state);
  await page.goto(`/play/klondike?seed=${seed}&v=draw1`);
  await page.waitForTimeout(1300);
  const home = await settled(page.getByTestId(`card-${move.code}`));
  // a column the card cannot go on
  const bad = [0, 1, 2, 3, 4, 5, 6].find((c) => c !== move.src.col && c !== move.to && state.tab[c]!.length > 0 && !options(state, move.src).some((o) => o.dest.k === 't' && o.dest.col === c))!;
  const t = await centreOf(page.getByTestId(`card-${state.tab[bad]!.at(-1)}`));
  await dragTo(page, move.code, t.x, t.y);
  await page.waitForTimeout(450);
  const back = await settled(page.getByTestId(`card-${move.code}`));
  expect(Math.abs(back.x - home.x)).toBeLessThan(1);
  expect(Math.abs(back.y - home.y)).toBeLessThan(1);
  await expect(moves(page)).toHaveText('0');
  await expect(page.getByTestId(`card-${move.code}`)).toHaveAttribute('data-pile', `t${move.src.col}`);
  // and dropped in the middle of the empty felt
  const board = (await page.getByTestId('kl-board').boundingBox())!;
  await dragTo(page, move.code, board.x + board.width / 2, board.y + board.height - 40);
  await page.waitForTimeout(450);
  const back2 = await settled(page.getByTestId(`card-${move.code}`));
  expect(Math.abs(back2.y - home.y)).toBeLessThan(1);
  await expect(moves(page)).toHaveText('0');
});

test('press, hold 700 ms without moving, then drag: it still lifts and moves the card', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Kh'));
  const { seed, state, move } = seedWithColumnMove();
  await putKlondikeSave(page, id, 'draw1', seed, state);
  await page.goto(`/play/klondike?seed=${seed}&v=draw1`);
  await page.waitForTimeout(1300);
  const dest = state.tab[move.to]!;
  const target = await centreOf(page.getByTestId(`card-${dest[dest.length - 1]}`));
  await dragTo(page, move.code, target.x, target.y, { hold: 700 });
  await expect(moves(page)).toHaveText('1');
  await expect(page.getByTestId(`card-${move.code}`)).toHaveAttribute('data-pile', `t${move.to}`);
});

test('while it is dragged the real card follows the pointer, rises above the others, and the landing spot is outlined', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Kr'));
  const { seed, state, move } = seedWithColumnMove();
  await putKlondikeSave(page, id, 'draw1', seed, state);
  await page.goto(`/play/klondike?seed=${seed}&v=draw1`);
  await page.waitForTimeout(1300);
  const card = page.getByTestId(`card-${move.code}`);
  const box = await settled(card);
  const dest = state.tab[move.to]!;
  const target = await centreOf(page.getByTestId(`card-${dest[dest.length - 1]}`));
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 10, box.y + 30, { steps: 3 });
  await page.mouse.move(target.x - box.width / 2 + 10, target.y - box.height / 2 + 30, { steps: 6 });
  const now = (await card.boundingBox())!;
  // the grab offset is kept exactly: the card sits where the pointer left it, give or take the lift
  expect(Math.abs(now.x - (target.x - box.width / 2))).toBeLessThan(box.width * 0.06 + 2);
  const z = await card.evaluate((e) => Number((e as HTMLElement).style.zIndex));
  expect(z).toBeGreaterThanOrEqual(5000);
  await expect(card).toHaveClass(/lifted/);
  // no copies and no dimmed original: the same single element, still fully opaque
  await expect(page.locator(`[data-id="${move.code}"]`)).toHaveCount(1);
  expect(await card.evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
  await expect(page.locator('.landing')).toHaveCount(1);
  await page.mouse.up();
  await expect(card).not.toHaveClass(/lifted/);
  await expect(page.locator('.landing')).toHaveCount(0);
});

test('Restart asks first, and puts the deal back without touching the move count', async ({ page }) => {
  test.setTimeout(60_000);
  await createProfile(page, uniqueName('Kz'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await page.waitForTimeout(1100);
  await expect(page.getByTestId('kl-restart')).toBeDisabled(); // nothing to take back yet
  await drawStock(page);
  await drawStock(page);
  await expect(moves(page)).toHaveText('2');
  const { p } = solutionFor('draw1', SEED);
  const drawn = p.stock.at(-1)!;
  await expect(page.getByTestId(`card-${drawn}`)).toHaveAttribute('data-pile', 'waste');
  await page.getByTestId('kl-restart').click();
  await expect(page.getByTestId('kl-restart-sheet')).toBeVisible();
  // no: nothing changes
  await page.getByTestId('kl-restart-no').click();
  await expect(page.getByTestId('kl-restart-sheet')).toHaveCount(0);
  await expect(moves(page)).toHaveText('2');
  await expect(page.getByTestId(`card-${drawn}`)).toHaveAttribute('data-pile', 'waste');
  // yes: the deal as dealt, the count kept, the undo list empty
  await page.getByTestId('kl-restart').click();
  await page.getByTestId('kl-restart-yes').click();
  await expect(page.getByTestId('kl-restart-sheet')).toHaveCount(0);
  await expect(page.getByTestId(`card-${drawn}`)).toHaveAttribute('data-pile', 'stock');
  await expect(moves(page)).toHaveText('2');
  await expect(page.getByTestId('kl-status')).toContainText('Stock 24 · Waste 0');
  await expect(page.getByTestId('kl-undo')).toBeDisabled();
  await expect(page.getByTestId('kl-restart')).toBeDisabled();
  await expect(page.getByTestId('shell-timer')).not.toHaveText('0:00'); // the clock was not reset
  // the column cards are back face-down as dealt
  const st0 = logic.initialState(p);
  await expect(page.getByTestId(`card-${st0.tab[6]![0]!}`)).toHaveAttribute('data-up', '0');
  await expect(page.getByTestId(`card-${st0.tab[6]![6]!}`)).toHaveAttribute('data-up', '1');
  expect(await pileOf(page, st0.tab[3]![3]!)).toBe('t3');
});

test('a card with no move shakes, shows no text, and moves nothing', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Kx'));
  let found: { seed: number; state: KState; code: number } | null = null;
  for (let seed = SEED; seed < SEED + 100 && !found; seed++) {
    const state = logic.initialState(logic.generate(seed, 'draw1'));
    for (let c = 0; c < 7 && !found; c++) {
      const col = state.tab[c]!;
      if (options(state, { k: 't', col: c, idx: col.length - 1 }).length === 0) found = { seed, state, code: col[col.length - 1]! };
    }
  }
  expect(found).not.toBeNull();
  await putKlondikeSave(page, id, 'draw1', found!.seed, found!.state);
  await page.goto(`/play/klondike?seed=${found!.seed}&v=draw1`);
  await page.waitForTimeout(1300);
  await watchShakes(page);
  await tapCard(page, found!.code);
  // the shake runs on the inner element, so it never fights the position transform (seen when it starts, not by polling a 320 ms animation)
  await expect.poll(() => shakes(page, found!.code)).toBeGreaterThan(0);
  await page.waitForTimeout(400);
  await expect(moves(page)).toHaveText('0');
  await expect(page.locator('.toast')).toHaveCount(0); // no nagging text
});

// ---- the fixes of the second review --------------------------------------------------------------------------

test('the stock is a labelled, focusable button: the label says what a press does, Enter draws, and the bar buttons are plain text', async ({ page }) => {
  await createProfile(page, uniqueName('Ka'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await page.waitForTimeout(1200);
  const draw = page.getByRole('button', { name: 'Draw from the stock, 24 left' });
  await expect(draw).toHaveCount(1);
  await expect(draw).toHaveAttribute('data-testid', 'kl-draw');
  // it sits on the pile
  const pile = (await page.getByTestId('slot-stock').boundingBox())!;
  const btn = (await draw.boundingBox())!;
  expect(Math.abs(btn.x - pile.x)).toBeLessThan(1.5);
  expect(Math.abs(btn.y - pile.y)).toBeLessThan(1.5);
  expect(Math.abs(btn.width - pile.width)).toBeLessThan(1.5);
  // a keyboard user reaches it and draws with Enter; the label follows the state
  await draw.focus();
  await expect(draw).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(moves(page)).toHaveText('1');
  await expect(page.getByRole('button', { name: 'Draw from the stock, 23 left' })).toBeFocused(); // focus stays where it was
  // the bar's buttons read as words: the icons are decoration
  for (const [id, name] of [['kl-undo', 'Undo'], ['kl-hint', 'Hint'], ['kl-restart', 'Restart']] as const) await expect(page.getByTestId(id)).toHaveAccessibleName(name);
  // a keyboard shortcut no longer throws the focus away
  await page.getByTestId('kl-hint').focus();
  await page.keyboard.press('u');
  await expect(moves(page)).toHaveText('2');
  await expect(page.getByTestId('kl-hint')).toBeFocused();
});

test('the label of the stock turns to "Turn the waste over" when the stock is out', async ({ page }) => {
  const id = await createProfile(page, uniqueName('Kw'));
  const st = logic.initialState(logic.generate(SEED, 'draw1'));
  const waste = st.stock.slice().reverse();
  await putKlondikeSave(page, id, 'draw1', SEED, { ...st, stock: [], waste, moves: 24 });
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByRole('button', { name: 'Turn the waste over' })).toHaveCount(1);
});

test('every tap on the stock draws, even a second one while the first card is still flying', async ({ page }) => {
  await createProfile(page, uniqueName('Kdt'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await page.waitForTimeout(1200);
  const b = (await page.getByTestId('slot-stock').boundingBox())!;
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(60);
  await page.touchscreen.tap(x, y); // while the card is still flying: Microsoft and MobilityWare take it too
  await expect(moves(page)).toHaveText('2');
  await expect(page.getByTestId('kl-status')).toContainText('Stock 22 · Waste 2');
});

test('a double tap on the last card of the stock draws it and stops: the waste is not turned over unseen', async ({ page }) => {
  test.setTimeout(90_000);
  await timedCase('double tap on the last stock card', async () => {
    const id = await freshProfile(page, 'Kdl');
    const st = logic.initialState(logic.generate(SEED, 'draw1'));
    await putKlondikeSave(page, id, 'draw1', SEED, { ...st, stock: [st.stock[0]!], waste: st.stock.slice(1), moves: 30 });
    await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
    await expect(page.getByTestId('kl-status')).toContainText('Stock 1 · Waste 23');
    await page.waitForTimeout(500);
    const b = (await page.getByTestId('slot-stock').boundingBox())!;
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;
    const real = await tapTwice(page, { x, y }, { x, y }, 80);
    if (real > 300) return `the taps were ${Math.round(real)} ms apart, the guard holds 350`; // a machine that slow made two separate taps
    await expect(page.getByTestId('kl-status')).toContainText('Stock 0 · Waste 24');
    await expect(moves(page)).toHaveText('31');
    await page.waitForTimeout(600); // only waits longer on a slow machine: the guard is over
    await calm(page);
    await page.touchscreen.tap(x, y); // the player has seen it: now it turns over
    await expect(page.getByTestId('kl-status')).toContainText('Stock 24 · Waste 0');
    return null;
  });
});

test('a double tap on a card does not also play the card it uncovers; a tap a moment later does', async ({ page }) => {
  test.setTimeout(90_000);
  await createProfile(page, uniqueName('Kdc'));
  // a column whose only face-up card has a move and whose face-down card below it has one too
  let found: { seed: number; state: KState; a: number; b: number; col: number } | null = null;
  for (let seed = SEED; seed < SEED + 400 && !found; seed++) {
    const state = logic.initialState(logic.generate(seed, 'draw1'));
    for (let c = 1; c < 7 && !found; c++) {
      const col = state.tab[c]!;
      const a = col[col.length - 1]!;
      const opts = options(state, { k: 't', col: c, idx: col.length - 1 });
      if (!opts.length) continue;
      const next = play(state, opts[0]!.move, 1)!;
      const nc = next.tab[c]!;
      const b = nc[nc.length - 1]!;
      if (options(next, { k: 't', col: c, idx: nc.length - 1 }).length > 0) found = { seed, state, a, b, col: c };
    }
  }
  expect(found, 'a deal with a double-tap trap').not.toBeNull();
  await timedCase('a double tap does not also play the card it uncovers', async () => {
    const id2 = await freshProfile(page, 'Kdc');
    await putKlondikeSave(page, id2, 'draw1', found!.seed, found!.state);
    await page.goto(`/play/klondike?seed=${found!.seed}&v=draw1`);
    await page.waitForTimeout(1300);
    const a = await settled(page.getByTestId(`card-${found!.a}`));
    const at = { x: a.x + 8, y: a.y + 8 };
    const real = await tapTwice(page, at, at, 120); // the second tap of a double tap lands on the card that was just turned up
    if (!gapIn(real, 120, 450)) return `the taps were ${Math.round(real)} ms apart`;
    flippedAt = Date.now(); // the next tap must wait out the guard from here
    await expect(moves(page)).toHaveText('1');
    await expect(page.getByTestId(`card-${found!.b}`)).toHaveAttribute('data-up', '1');
    await expect(page.getByTestId(`card-${found!.b}`)).toHaveAttribute('data-pile', `t${found!.col}`);
    // once the player has seen it, it plays
    await tapCard(page, found!.b);
    await expect(moves(page)).toHaveText('2');
    return null;
  });
});

/** A position where the solver's hint is a card move that is NOT the card's first (best-scored) option, so the tap and the hint disagree. */
function hintTapTrap(): { seed: number; state: KState; card: number; hintMove: number; destPile: string } | null {
  for (let seed = SEED; seed < SEED + 40; seed++) {
    const p = logic.generate(seed, 'draw1');
    let st = logic.initialState(p);
    const { plan } = solve(st, 1, SCAN_BUDGET);
    for (let i = 0; i < plan.length; i++) {
      const m = plan[i]!;
      if (mvKind(m) === K.DRAW || mvKind(m) === K.RECYCLE) {
        st = play(st, m, 1)!;
        continue;
      }
      // what Hint would say here: the first step of the winning line from this very position
      const h = new HintPlanner().hint(st, 1);
      if (h && !h.stock && h.dest) {
        const src = sourceOfMove(st, h.move);
        const opts = options(st, src);
        if (opts.length > 1 && opts[0]!.move !== h.move) {
          const dest = h.dest.k === 'f' ? '' : `t${h.dest.col}`;
          return { seed, state: st, card: h.card, hintMove: h.move, destPile: dest };
        }
      }
      st = play(st, m, 1)!;
    }
  }
  return null;
}

test('tapping the card Hint points at plays the hinted move, not the card\'s other favourite', async ({ page }) => {
  test.setTimeout(90_000);
  const id = await createProfile(page, uniqueName('Kht'));
  const trap = hintTapTrap();
  expect(trap, 'a position where the hint and the best-scored option differ').not.toBeNull();
  await putKlondikeSave(page, id, 'draw1', trap!.seed, trap!.state, 60_000);
  await page.goto(`/play/klondike?seed=${trap!.seed}&v=draw1`);
  await expect(moves(page)).toHaveText(String(trap!.state.moves));
  await page.waitForTimeout(500);
  await page.getByTestId('kl-hint').click();
  await expect(page.getByTestId(`card-${trap!.card}`).locator('.hl-src')).toHaveCount(1);
  await tapCard(page, trap!.card);
  await expect(moves(page)).toHaveText(String(trap!.state.moves + 1));
  await expect(page.getByTestId(`card-${trap!.card}`)).toHaveAttribute('data-pile', trap!.destPile === '' ? /^f\d$/ : trap!.destPile);
});

test('Hint and Auto-finish are answered by a Web Worker, and the page still plays if no worker can start', async ({ page, browser }) => {
  test.setTimeout(90_000);
  const id = await createProfile(page, uniqueName('Kwk'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await page.getByTestId('kl-hint').click();
  await expect(page.locator('.hl')).not.toHaveCount(0);
  expect(page.workers().some((w) => /solver\.worker/.test(w.url())), `workers: ${page.workers().map((w) => w.url()).join(', ')}`).toBe(true);
  void id;
  // no worker: the same page, the same answers, on the main thread
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p2 = await ctx.newPage();
  await p2.addInitScript(() => {
    (window as unknown as { Worker?: unknown }).Worker = undefined;
  });
  await createProfile(p2, uniqueName('Kwm'));
  await p2.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(p2.getByTestId('kl-board')).toBeVisible();
  await p2.getByTestId('kl-hint').click();
  await expect(p2.locator('.hl')).not.toHaveCount(0);
  expect(p2.workers().filter((w) => /solver\.worker/.test(w.url()))).toHaveLength(0);
  await ctx.close();
});

test('a Hint that takes the solver a full second does not freeze the page: frames keep coming, and the button shows it is thinking', async ({ page }) => {
  test.setTimeout(90_000);
  const id = await createProfile(page, uniqueName('Kfz'));
  // a shuffle that is not on the winnable list: the solver spends its whole budget (about a second) and finds nothing
  const hard = initialKState(dealFrom(1, 1));
  await putKlondikeSave(page, id, 'draw1', SEED, hard, 30_000);
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(moves(page)).toHaveText('0');
  await page.waitForTimeout(400); // before the 800 ms warm-up starts
  await page.evaluate(() => {
    const w = window as unknown as { __gap: number; __last: number };
    w.__gap = 0;
    w.__last = performance.now();
    const tick = () => {
      const now = performance.now();
      w.__gap = Math.max(w.__gap, now - w.__last);
      w.__last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.getByTestId('kl-hint').click();
  await expect(page.getByTestId('kl-hint')).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('.hl')).not.toHaveCount(0, { timeout: 20_000 });
  const gap = await page.evaluate(() => (window as unknown as { __gap: number }).__gap);
  // a frozen page would show a gap as long as the solver's whole second; a busy CI runner stretches frames, so the line sits well above 250 ms
  expect(gap, 'the longest gap between two frames while the solver ran').toBeLessThan(750);
  await expect(page.getByTestId('kl-hint')).toHaveAttribute('aria-busy', 'false');
});

test('the Auto-finish button floats only where it covers no card', async ({ page }) => {
  test.setTimeout(150_000);
  const id = await createProfile(page, uniqueName('Kfl'));
  const { p, plan } = solutionFor('draw1', SEED);
  let st = logic.initialState(p);
  let i = 0;
  while (!allFaceUp(st)) st = play(st, plan[i++]!, p.draw)!;
  await putKlondikeSave(page, id, 'draw1', SEED, st, 90_000);
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-autofinish')).toBeVisible();
  await page.waitForTimeout(400);
  const f = (await page.getByTestId('kl-autofinish').boundingBox())!;
  for (const c of await page.locator('[data-id]').all()) {
    const b = (await c.boundingBox())!;
    const hit = b.x < f.x + f.width && f.x < b.x + b.width && b.y < f.y + f.height && f.y < b.y + b.height;
    expect(hit, `card ${await c.getAttribute('data-id')} is under the Auto-finish button`).toBe(false);
  }
});

test('fast stock taps are all applied: six taps about 130 ms apart draw six times in Draw 3 (none is thrown away while the cards fly)', async ({ page }) => {
  await createProfile(page, uniqueName('Kq'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw3`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await page.waitForTimeout(1300); // the deal-in
  const b = (await page.getByTestId('slot-stock').boundingBox())!;
  for (let i = 0; i < 6; i++) {
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(100);
  }
  await expect(page.getByTestId('kl-status')).toContainText('Stock 6 · Waste 18');
  await expect(moves(page)).toHaveText('6');
});

/** A position of this deal's solution where a column has two face-up cards and, once the top one is sent up, the second can go too. */
function doubleTapSpot() {
  const { p, plan } = solutionFor('draw1', SEED);
  let st = logic.initialState(p);
  for (const m of plan) {
    for (let col = 0; col < 7; col++) {
      const n = st.tab[col]!.length;
      if (n - st.down[col]! < 2) continue;
      const first = options(st, { k: 't', col, idx: n - 1 })[0];
      if (!first) continue;
      const next = play(st, first.move, p.draw)!;
      if (options(next, { k: 't', col, idx: n - 2 }).length > 0) return { st, col, top: st.tab[col]![n - 1]!, below: st.tab[col]![n - 2]! };
    }
    st = play(st, m, p.draw)!;
  }
  throw new Error('no double-tap spot in this solution');
}

test('a double tap on a column card plays that card and no other (the card under it is not a second request)', async ({ page }) => {
  test.setTimeout(90_000);
  const { st, col, top, below } = doubleTapSpot();
  await timedCase('a double tap on a column card', async () => {
    const id = await freshProfile(page, 'Kd');
    await putKlondikeSave(page, id, 'draw1', SEED, st, 90_000);
    await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
    await expect(moves(page)).toHaveText(String(st.moves));
    await page.waitForTimeout(1300);
    const box = await settled(page.getByTestId(`card-${top}`));
    const at = { x: box.x + 10, y: box.y + 10 };
    const real = await tapTwice(page, at, at, 120); // lands on the card the first move uncovered: it was on show, so 300 ms
    if (!gapIn(real, 120, 300)) return `the taps were ${Math.round(real)} ms apart`;
    await page.waitForTimeout(700);
    await expect(moves(page)).toHaveText(String(st.moves + 1));
    expect(await pileOf(page, below)).toBe(`t${col}`);
    return null;
  });
});

test('the kings stay on the foundations while the table celebrates: the result opens over a finished table, not an empty one', async ({ page }) => {
  test.setTimeout(150_000);
  const id = await createProfile(page, uniqueName('Kk'));
  const { p, plan } = solutionFor('draw1', SEED);
  let st = logic.initialState(p);
  let i = 0;
  while (!allFaceUp(st)) st = play(st, plan[i++]!, p.draw)!;
  await putKlondikeSave(page, id, 'draw1', SEED, st, 90_000);
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-autofinish')).toBeVisible();
  await page.getByTestId('kl-autofinish').click();
  await expect(page.getByTestId('kl-board')).toHaveClass(/celebrating/, { timeout: 60_000 });
  // while queens are thrown off, no king has an animation: they never leave
  await expect
    .poll(() =>
      page.evaluate(() => {
        const n = (sel: string) => Array.from(document.querySelectorAll(sel)).reduce((a, e) => a + e.getAnimations().length, 0);
        return n('[data-pile^="f"][data-idx="11"]') > 0 && n('[data-pile^="f"][data-idx="12"]') === 0;
      }),
    )
    .toBe(true);
  await expect(page.getByTestId('done-sheet')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(800);
  // behind the sheet, and after the table is quiet again, all four kings are on their places
  const places = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-pile^="f"][data-idx="12"]')).map((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, op: getComputedStyle(e).opacity };
    }),
  );
  expect(places).toHaveLength(4);
  for (const k of places) expect(Number(k.op)).toBe(1);
});

// ---- the double-tap guard is by PLACE: the same spot is held for 300 ms (450 when the card under it was not on show), nowhere else ----

/** A deal where a column's only face-up card has a move and the face-down card it uncovers has one too (the second tap would play it unseen). */
function flipTrap() {
  for (let seed = SEED; seed < SEED + 400; seed++) {
    const state = logic.initialState(logic.generate(seed, 'draw1'));
    for (let c = 1; c < 7; c++) {
      const col = state.tab[c]!;
      const opts = options(state, { k: 't', col: c, idx: col.length - 1 });
      if (!opts.length) continue;
      const next = play(state, opts[0]!.move, 1)!;
      const nc = next.tab[c]!;
      if (options(next, { k: 't', col: c, idx: nc.length - 1 }).length > 0) return { seed, state, a: col[col.length - 1]!, b: nc[nc.length - 1]!, col: c };
    }
  }
  throw new Error('no deal with a flip trap');
}

/** A position of a solution where the waste's top card has a move and the card under it has one too (`fan`: how many cards the waste shows then). */
function wasteTrap(variant: 'draw1' | 'draw3', fan: number) {
  const { p, plan } = solutionFor(variant, SEED);
  let st = logic.initialState(p);
  for (const m of plan) {
    if (st.waste.length >= 2 && Math.min(p.draw === 3 ? 3 : 1, st.waste.length) === fan) {
      const first = options(st, { k: 'w' })[0];
      if (first) {
        const next = play(st, first.move, p.draw)!;
        if (options(next, { k: 'w' }).length > 0) return { st, top: st.waste[st.waste.length - 1]!, below: st.waste[st.waste.length - 2]! };
      }
    }
    st = play(st, m, p.draw)!;
  }
  throw new Error(`no waste trap in this solution (${variant}, ${fan} shown)`);
}

// The cases sit well inside the windows, and each one measures the gap it really made: a machine too slow for the case retries it, then skips it.
for (const gap of [150, 250, 380]) {
  test(`a double tap in place (${gap} ms apart) on a column card that turns one up plays exactly one card`, async ({ page }) => {
    test.setTimeout(120_000);
    const f = flipTrap();
    await timedCase(`flip, ${gap} ms`, async () => {
      const id = await freshProfile(page, 'Kp');
      await putKlondikeSave(page, id, 'draw1', f.seed, f.state);
      await page.goto(`/play/klondike?seed=${f.seed}&v=draw1`);
      await page.waitForTimeout(1300);
      const a = await settled(page.getByTestId(`card-${f.a}`));
      const at = { x: a.x + 8, y: a.y + 8 };
      const real = await tapTwice(page, at, at, gap);
      if (!gapIn(real, gap, 450)) return `the taps were ${Math.round(real)} ms apart`;
      await page.waitForTimeout(700);
      await expect(moves(page)).toHaveText('1');
      expect(await pileOf(page, f.b)).toBe(`t${f.col}`);
      return null;
    });
  });

  test(`a double tap in place (${gap} ms apart) on the waste plays exactly one card (Draw 1)`, async ({ page }) => {
    test.setTimeout(120_000);
    const { st, top, below } = wasteTrap('draw1', 1);
    await timedCase(`waste draw 1, ${gap} ms`, async () => {
      const id = await freshProfile(page, 'Kw');
      await putKlondikeSave(page, id, 'draw1', SEED, st, 90_000);
      await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
      await expect(moves(page)).toHaveText(String(st.moves));
      await page.waitForTimeout(1300);
      const t = await settled(page.getByTestId(`card-${top}`));
      const at = { x: t.x + t.width / 2, y: t.y + t.height / 2 };
      const real = await tapTwice(page, at, at, gap);
      if (!gapIn(real, gap, 450)) return `the taps were ${Math.round(real)} ms apart`;
      await page.waitForTimeout(700);
      await expect(moves(page)).toHaveText(String(st.moves + 1));
      expect(await pileOf(page, below)).toBe('waste');
      return null;
    });
  });
}

// Draw 3: a fan of two or three cards has already shown the card under the top one, so the SHORT window (300 ms) holds, not the long one
for (const [gap, win, plays] of [
  [150, 300, 1],
  [230, 300, 1],
  [380, 300, 2], // past 300 ms the second tap is deliberate: the guard has let go, though 450 ms (the unseen window) has not passed
] as const) {
  test(`a double tap in place (${gap} ms apart) on a Draw 3 waste of three cards plays ${plays === 1 ? 'one card' : 'both cards'}`, async ({ page }) => {
    test.setTimeout(120_000);
    const { st, top } = wasteTrap('draw3', 3);
    await timedCase(`waste draw 3, ${gap} ms`, async () => {
      const id = await freshProfile(page, 'Kx');
      await putKlondikeSave(page, id, 'draw3', SEED, st, 90_000);
      await page.goto(`/play/klondike?seed=${SEED}&v=draw3`);
      await expect(moves(page)).toHaveText(String(st.moves));
      await page.waitForTimeout(1300);
      const t = await settled(page.getByTestId(`card-${top}`));
      const at = { x: t.x + t.width / 3, y: t.y + t.height / 2 };
      const real = await tapTwice(page, at, at, gap);
      if (plays === 1 ? !gapIn(real, gap, win) : real < win + 25 || real > gap + 90) return `the taps were ${Math.round(real)} ms apart`;
      await page.waitForTimeout(700);
      await expect(moves(page)).toHaveText(String(st.moves + plays));
      return null;
    });
  });
}

test('two different cards of one column tapped 180 ms apart both play: the guard holds a place, not a pile', async ({ page }) => {
  test.setTimeout(120_000);
  const { st, col, top, below } = doubleTapSpot();
  await timedCase('two cards of one column', async () => {
    const id = await freshProfile(page, 'Kq');
    await putKlondikeSave(page, id, 'draw1', SEED, st, 90_000);
    await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
    await expect(moves(page)).toHaveText(String(st.moves));
    await page.waitForTimeout(1300);
    const a = await settled(page.getByTestId(`card-${top}`));
    const b = await settled(page.getByTestId(`card-${below}`));
    const first = { x: a.x + 10, y: a.y + 10 };
    const second = { x: b.x + 10, y: b.y + 10 };
    expect(Math.hypot(first.x - second.x, first.y - second.y), 'the two cards are a fan step apart').toBeGreaterThan(16);
    const real = await tapTwice(page, first, second, 180);
    if (!gapIn(real, 180, 300)) return `the taps were ${Math.round(real)} ms apart`; // inside the window, so only the place lets the second through
    await expect(moves(page)).toHaveText(String(st.moves + 2));
    expect(await pileOf(page, below), 'the second card went too').not.toBe(`t${col}`);
    expect(await pileOf(page, top)).not.toBe(`t${col}`);
    return null;
  });
});

// ---- the bar's buttons keep their labels inside them, with Auto-finish offered, on every phone width ----
for (const [w, h] of [
  [320, 568],
  [344, 640],
  [360, 640],
  [375, 667],
  [390, 844],
  [412, 915],
  [421, 900],
  [430, 932],
  [440, 956],
  [480, 900],
] as const) {
  test(`the bar's labels sit inside their buttons with Auto-finish offered, ${w}x${h}`, async ({ page }) => {
    test.setTimeout(60_000);
    const id = await createProfile(page, uniqueName('Kb'));
    const { p, plan } = solutionFor('draw1', SEED);
    let st = logic.initialState(p);
    let i = 0;
    while (!allFaceUp(st)) st = play(st, plan[i++]!, p.draw)!;
    await putKlondikeSave(page, id, 'draw1', SEED, st, 90_000);
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
    await expect(page.getByTestId('kl-finish')).toBeVisible();
    // every icon and label keeps 4 px inside its button on both sides, in whatever font the machine has (ARCADE_E2E_FONT=Verdana is the wide one),
    // and the buttons stay inside the bar
    const bad = await page.evaluate((vw) =>
      Array.from(document.querySelectorAll('.bar .act')).flatMap((b) => {
        const r = b.getBoundingClientRect();
        const out: string[] = [];
        if (r.height < 44) out.push(`${b.getAttribute('data-testid')} is ${r.height}px high`);
        const need = 4;
        for (const e of Array.from(b.querySelectorAll('.ic, .lb *, .lb'))) {
          const c = e.getBoundingClientRect();
          if (c.width > 0 && (c.left < r.left + need || c.right > r.right - need)) out.push(`${b.getAttribute('data-testid')}: ${e.className || e.tagName} has ${Math.round((Math.min(c.left - r.left, r.right - c.right)) * 10) / 10}px of margin, needs ${need}`);
        }
        return out;
      }),
      w,
    );
    expect(bad).toEqual([]);
    const bar = await page.evaluate(() => {
      const el = document.querySelector('.bar')!;
      return { over: el.scrollWidth > el.clientWidth + 0.5, page: document.documentElement.scrollWidth > innerWidth };
    });
    expect(bar, 'the bar and the page do not scroll sideways').toEqual({ over: false, page: false });
  });
}
