import { expect, test } from './fixtures';
import { K, allFaceUp, mvKind, options, play, sourceCard } from '../games/klondike/rules';
import type { KState } from '../games/klondike/rules';
import logic from '../games/klondike/index';
import {
  SEED,
  centreOf,
  destOfMove,
  dragCard,
  dragTo,
  drawStock,
  pileOf,
  putKlondikeSave,
  sameDest,
  seedWithColumnMove,
  settled,
  solutionFor,
  sourceOfMove,
  tableSnapshot,
  tapCard,
} from './cards';
import { createProfile, saveOnServer, uniqueName } from './helpers';
import type { Page } from '@playwright/test';

// Touch input throughout: taps are touches, and a tap acts on release (so the sheet a winning tap opens must survive the click).
test.use({ hasTouch: true });

const isDone = (s: KState) => s.found.every((f) => f === 13);
const moves = (page: Page) => page.getByTestId('kl-moves');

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
    return 'drag';
  }
  const i = options(s, src).findIndex((o) => sameDest(o.dest, dest));
  expect(i, "the solver move is one of the card's legal destinations").toBeGreaterThanOrEqual(0);
  const code = sourceCard(s, src);
  for (let k = 0; k <= i; k++) await tapCard(page, code);
  return i === 0 ? 'tap' : 'cycle';
}

test('plays a Draw 1 deal to the completion sheet by tapping and dragging; a reload mid-game restores the table', async ({ page }) => {
  test.setTimeout(240_000);
  await createProfile(page, uniqueName('Kl'));
  await page.goto(`/play/klondike?seed=${SEED}&v=draw1`);
  await expect(page.getByTestId('kl-board')).toBeVisible();
  await expect(moves(page)).toHaveText('0');
  await expect(page.getByTestId('kl-status')).toContainText('Stock 24 · Waste 0');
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
  const card = page.getByTestId(`card-${found!.code}`);
  await tapCard(page, found!.code);
  // the shake runs on the inner element, so it never fights the position transform
  await expect.poll(() => card.locator('.shk').evaluate((e) => e.getAnimations().length), { timeout: 600 }).toBeGreaterThan(0);
  await page.waitForTimeout(400);
  await expect(moves(page)).toHaveText('0');
  await expect(page.locator('.toast')).toHaveCount(0); // no nagging text
});
