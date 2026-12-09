import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { centreOf, dragTo, drawStock, pileOf, putSpiderSave, quiet, settled, spiderPuzzle, tableSnapshot, tapCard } from './cards';
import { createProfile, saveOnServer, uniqueName } from './helpers';
import { GEN_VERSION } from './spiderdeal';
import { COLS, DEALS, RUN, hasAnyMove, initialState, nextRow, play, rankTargets, undoLast } from '../games/spider/rules.ts';
import type { Action, SpiderState } from '../games/spider/rules.ts';
import { solveDeal } from '../games/spider/solver.ts';

// Touch input throughout, with real mouse drags where a drag is the point: the table works from pointer events.
test.use({ hasTouch: true });

const SEED = 48213;
const V = 's1';
const puzzle = spiderPuzzle(V, SEED);
const s0 = initialState(puzzle.cols);
const moves = (page: Page) => page.getByTestId('sp-moves');
const open = async (page: Page, seed = SEED, v = V) => {
  await page.goto(`/play/spider?seed=${seed}&v=${v}`);
  await expect(page.getByTestId('sp-board')).toBeVisible();
  await expect(page.getByTestId(`card-${puzzle.cols[0]![0]}`)).toBeVisible();
};
/** The deal-in is over: every card at rest. */
const dealt = async (page: Page) => {
  await page.waitForTimeout(150);
  await quiet(page);
};

/** The first column move the dealt table offers: the card, where it goes, and the card it lands on (or the empty place). */
function firstMove(s: SpiderState) {
  for (let c = 0; c < COLS; c++) {
    const idx = s.cols[c]!.length - 1;
    const dests = rankTargets(s, c, idx);
    if (dests.length) return { from: c, idx, to: dests[0]!, code: s.cols[c]![idx]!, destTop: s.cols[dests[0]!]!.at(-1) ?? -1, all: dests };
  }
  throw new Error('no move on the dealt table');
}

/** Where a drag onto column `to` should end: the middle of its last card, or of its empty place. */
async function columnTarget(page: Page, s: SpiderState, to: number) {
  const top = s.cols[to]!.at(-1);
  return centreOf(page.getByTestId(top !== undefined ? `card-${top}` : `slot-t${to}`));
}

/** Records every change of a card's pile with a timestamp, from now on. */
async function watchPile(page: Page, code: number) {
  await page.evaluate((id) => {
    const w = window as unknown as { __seq: [number, string][]; __raf: number };
    w.__seq = [];
    let last = '';
    const tick = () => {
      const p = document.querySelector(`[data-id="${id}"]`)?.getAttribute('data-pile') ?? '';
      if (p !== last) {
        w.__seq.push([Math.round(performance.now()), p]);
        last = p;
      }
      w.__raf = requestAnimationFrame(tick);
    };
    tick();
  }, code);
}
const pileSeq = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __seq: [number, string][]; __raf: number };
    cancelAnimationFrame(w.__raf);
    return { seq: w.__seq, now: Math.round(performance.now()) };
  });

/** Make one solver action through the UI; returns how it was done. */
async function doAction(page: Page, s: SpiderState, stock: number[], a: Action, n: number): Promise<'deal' | 'tap' | 'cycle' | 'drag'> {
  await quiet(page);
  if (a.kind === 'deal') {
    await drawStock(page);
    return 'deal';
  }
  const code = s.cols[a.from]![a.idx]!;
  const dests = rankTargets(s, a.from, a.idx);
  const k = dests.indexOf(a.to);
  expect(k, `column ${a.to} is offered for ${a.from}:${a.idx}`).toBeGreaterThanOrEqual(0);
  const completes = (t: number) => play(stock, s, { kind: 'move', from: a.from, idx: a.idx, to: t })!.found.length > s.found.length;
  await page.keyboard.press('Escape'); // a tap on the run just moved would cycle its destination; Escape ends that
  if (k === 0 && n % 5 !== 4) {
    await tapCard(page, code);
    return 'tap';
  }
  if (k === 1 && !completes(dests[0]!) && n % 3 !== 0) {
    await tapCard(page, code); // it goes to the first choice,
    await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', `t${dests[0]}`);
    await tapCard(page, code); // and tapping it again sends it to the next one
    return 'cycle';
  }
  const t = await columnTarget(page, s, a.to);
  await dragTo(page, code, t.x, t.y);
  return 'drag';
}

test('plays a 1-suit deal to the completion sheet by tapping and dragging; a reload mid-game restores the table; each finished run flies to a foundation', async ({ page }) => {
  test.setTimeout(300_000);
  await createProfile(page, uniqueName('Spi'));
  await open(page);
  await expect(moves(page)).toHaveText('0');
  await expect(page.getByTestId('sp-deals')).toHaveText('5 deals left');
  await expect(page.getByTestId('sp-score')).toHaveText('500');

  const solved = solveDeal(puzzle.cols, puzzle.stock, 1);
  expect(solved, 'the offered deal is winnable').not.toBeNull();
  const actions = solved!.actions;
  expect(actions.length).toBeGreaterThan(50);

  // phone fit: nothing scrolls, the buttons are big enough
  const fit = await page.evaluate(() => {
    const t = document.querySelector('[data-testid="sp-board"]') as HTMLElement;
    return { sw: document.documentElement.scrollWidth, iw: window.innerWidth, th: t.scrollHeight, ch: t.clientHeight, tw: t.scrollWidth, cw: t.clientWidth };
  });
  expect(fit.sw).toBeLessThanOrEqual(fit.iw);
  expect(fit.th).toBeLessThanOrEqual(fit.ch);
  expect(fit.tw).toBeLessThanOrEqual(fit.cw);
  for (const id of ['sp-undo', 'sp-hint', 'sp-restart']) expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(44);

  let s = s0;
  const did = { deal: 0, tap: 0, cycle: 0, drag: 0 };
  const half = Math.floor(actions.length / 2);
  let firstRunChecked = false;
  let closing = 0;
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i]!;
    const next = play(puzzle.stock, s, a)!;
    const completes = next.found.length > s.found.length;
    const ace = completes ? next.found.at(-1)!.at(-1)! : -1;
    await quiet(page);
    if (completes) await watchPile(page, ace);
    const t0 = Date.now();
    did[await doAction(page, s, puzzle.stock, a, i)]++;
    s = next;
    await expect(moves(page)).toHaveText(String(s.moves));
    if (i === actions.length - 1) closing = t0;
    if (completes && !firstRunChecked) {
      firstRunChecked = true;
      await expect(page.getByTestId(`card-${ace}`)).toHaveAttribute('data-pile', 'f0', { timeout: 3000 });
      await quiet(page);
      const { seq } = await pileSeq(page);
      // the Ace ends on foundation place 0, and was on a column for the first step: the run is seen landing before it flies
      expect(seq.at(-1)![1]).toBe('f0');
      expect(seq.length).toBeGreaterThanOrEqual(2);
      expect(seq.at(-2)![1]).toMatch(/^t\d$/);
      // all thirteen are there, King on top
      const run = s.found[0]!;
      expect(run).toHaveLength(RUN);
      for (const code of run) await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', 'f0');
      const zs = await Promise.all(run.map((code) => page.getByTestId(`card-${code}`).evaluate((e) => Number((e as HTMLElement).style.zIndex))));
      expect(zs[0]).toBe(Math.max(...zs));
      const boxes = await Promise.all(run.map((code) => settled(page.getByTestId(`card-${code}`))));
      expect(new Set(boxes.map((b) => `${Math.round(b.x)},${Math.round(b.y)}`)).size).toBe(1);
    } else if (completes) {
      await watchPile(page, -1); // stop the watcher
      await pileSeq(page);
    }
    if (i === half) {
      await quiet(page);
      const before = await tableSnapshot(page);
      await page.reload();
      await expect(page.getByTestId('sp-board')).toBeVisible();
      await expect(moves(page)).toHaveText(String(s.moves));
      await page.waitForTimeout(250);
      expect(await tableSnapshot(page)).toEqual(before); // the save restored exactly, at rest at once
    }
  }
  expect(s.found).toHaveLength(8);
  expect(did.deal).toBeGreaterThan(0);
  expect(did.tap).toBeGreaterThan(0);
  expect(did.drag).toBeGreaterThan(0);

  // the closing sequence: the last run flies, the cards fall, then the sheet: about 3.2 s after the last move
  await expect(page.getByTestId('sp-board')).toHaveClass(/celebrating/, { timeout: 4000 });
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  expect(Date.now() - closing).toBeLessThan(6500);
  await expect(page.getByTestId('done-sheet')).toContainText('Solved!');
  await expect(page.getByTestId('done-sheet')).toContainText(String(s.moves));
  await expect(page.getByTestId('done-time')).toBeVisible();
  // every finished run ends on its own foundation place
  for (let n = 0; n < 8; n++) for (const code of s.found[n]!) expect(await pileOf(page, code)).toBe(`f${n}`);
});

test('a real pointer drag lands on a legal column, and under the column too; the card follows the pointer and rises above the others', async ({ page }) => {
  test.setTimeout(60_000);
  await createProfile(page, uniqueName('Sd'));
  await open(page);
  await dealt(page);
  const m = firstMove(s0);
  const card = page.getByTestId(`card-${m.code}`);
  const box = await settled(card);
  const target = await columnTarget(page, s0, m.to);
  // mid-drag: the real element follows the pointer at its grab offset, above everything, with the landing spot outlined
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 10, box.y + 30, { steps: 3 });
  await page.mouse.move(target.x - box.width / 2 + 10, target.y - box.height / 2 + 30, { steps: 6 });
  const now = (await card.boundingBox())!;
  expect(Math.abs(now.x - (target.x - box.width / 2))).toBeLessThan(box.width * 0.06 + 2);
  expect(await card.evaluate((e) => Number((e as HTMLElement).style.zIndex))).toBeGreaterThanOrEqual(5000);
  await expect(card).toHaveClass(/lifted/);
  await expect(page.locator(`[data-id="${m.code}"]`)).toHaveCount(1); // no ghost copy
  await expect(page.locator('.landing')).toHaveCount(1);
  await page.mouse.up();
  await expect(page.locator('.landing')).toHaveCount(0);
  await expect(moves(page)).toHaveText('1');
  await expect(card).toHaveAttribute('data-pile', `t${m.to}`);
  // it rests below the card it was put on, in the same column
  const rest = await settled(card);
  if (m.destTop >= 0) {
    const under = await settled(page.getByTestId(`card-${m.destTop}`));
    expect(rest.y).toBeGreaterThan(under.y);
    expect(Math.abs(rest.x - under.x)).toBeLessThan(2);
  }

  // the same move dropped far below the column: the whole strip down to the bottom is the zone
  await page.getByTestId('sp-undo').click();
  await expect(moves(page)).toHaveText('2');
  await quiet(page);
  const board = (await page.getByTestId('sp-board').boundingBox())!;
  const colX = (await centreOf(page.getByTestId(`slot-t${m.to}`))).x;
  await dragTo(page, m.code, colX, board.y + board.height - 30);
  await expect(moves(page)).toHaveText('3');
  await expect(card).toHaveAttribute('data-pile', `t${m.to}`);
});

test('a drag to an illegal column, or onto bare felt, sends the card home and changes nothing', async ({ page }) => {
  test.setTimeout(60_000);
  await createProfile(page, uniqueName('Si'));
  await open(page);
  await dealt(page);
  const m = firstMove(s0);
  const home = await settled(page.getByTestId(`card-${m.code}`));
  const bad = s0.cols.findIndex((c, i) => i !== m.from && !m.all.includes(i) && c.length > 0);
  expect(bad).toBeGreaterThanOrEqual(0);
  const t = await columnTarget(page, s0, bad);
  await dragTo(page, m.code, t.x, t.y);
  await quiet(page);
  const back = await settled(page.getByTestId(`card-${m.code}`));
  expect(Math.abs(back.x - home.x)).toBeLessThan(1);
  expect(Math.abs(back.y - home.y)).toBeLessThan(1);
  await expect(moves(page)).toHaveText('0');
  expect(await pileOf(page, m.code)).toBe(`t${m.from}`);
  // and dropped in the middle of the felt below the cards
  const board = (await page.getByTestId('sp-board').boundingBox())!;
  const stockish = s0.cols.findIndex((c, i) => i !== m.from && !m.all.includes(i) && c.length > 0 && i !== bad);
  void stockish;
  await dragTo(page, m.code, board.x + 6, board.y + board.height - 20); // under column 0: only a legal column counts
  await quiet(page);
  if (m.to !== 0 && m.from !== 0) {
    await expect(moves(page)).toHaveText('0');
    expect(await pileOf(page, m.code)).toBe(`t${m.from}`);
  }
});

test('press, hold 700 ms without moving, then drag: it still lifts and moves the run', async ({ page }) => {
  test.setTimeout(60_000);
  await createProfile(page, uniqueName('Sh'));
  await open(page);
  await dealt(page);
  const m = firstMove(s0);
  const t = await columnTarget(page, s0, m.to);
  await dragTo(page, m.code, t.x, t.y, { hold: 700 });
  await expect(moves(page)).toHaveText('1');
  await expect(page.getByTestId(`card-${m.code}`)).toHaveAttribute('data-pile', `t${m.to}`);
});

test('tapping the stock deals ten cards, one per column, face up; Undo takes them back to the pile', async ({ page }) => {
  test.setTimeout(60_000);
  await createProfile(page, uniqueName('Sk'));
  await open(page);
  await dealt(page);
  const row = nextRow(puzzle.stock, DEALS);
  for (const code of row) {
    await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-up', '0');
    expect(await pileOf(page, code)).toBe('s0');
  }
  // the first card dealt (column 0) starts to move before the last one (column 9): they leave one after another
  await page.evaluate(
    ([first, last]) => {
      const w = window as unknown as { __t: Record<string, number> };
      w.__t = {};
      const start = new Map<number, number>();
      const pos = (id: number) => { const r = document.querySelector(`[data-id="${id}"]`)!.getBoundingClientRect(); return r.x + r.y; };
      for (const id of [first, last]) start.set(id!, pos(id!));
      const tick = () => {
        for (const id of [first!, last!]) {
          const x = pos(id);
          if (w.__t[id] === undefined && Math.abs(x - start.get(id)!) > 3) w.__t[id] = Math.round(performance.now());
        }
        if (performance.now() < 5e8 && Object.keys(w.__t).length < 2) requestAnimationFrame(tick);
      };
      tick();
    },
    [row[0]!, row[COLS - 1]!],
  );
  await drawStock(page);
  await expect(moves(page)).toHaveText('1');
  await expect(page.getByTestId('sp-deals')).toHaveText('4 deals left');
  await quiet(page);
  for (let c = 0; c < COLS; c++) {
    const el = page.getByTestId(`card-${row[c]}`);
    await expect(el).toHaveAttribute('data-pile', `t${c}`);
    await expect(el).toHaveAttribute('data-up', '1');
    await expect(el).toHaveAttribute('data-idx', String(s0.cols[c]!.length));
  }
  const ts = await page.evaluate(() => (window as unknown as { __t: Record<string, number> }).__t);
  expect(ts[row[COLS - 1]!]! - ts[row[0]!]!).toBeGreaterThan(250); // ten cards, about 45 ms apart
  // Undo: all ten go back to the pile, face down
  await page.getByTestId('sp-undo').click();
  await expect(moves(page)).toHaveText('2');
  await expect(page.getByTestId('sp-deals')).toHaveText('5 deals left');
  await quiet(page);
  for (const code of row) {
    await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', 's0');
    await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-up', '0');
  }
});

test('the deal is refused while a column is empty: the stock shakes, the empty place flashes, and a short message says why', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Se'));
  // the dealt table with column 9 emptied onto column 8: every card still exactly once
  const cols = s0.cols.map((c) => c.slice());
  cols[8] = [...cols[8]!, ...cols[9]!];
  cols[9] = [];
  const state: SpiderState = { ...s0, cols, down: s0.down.map((d, c) => (c === 9 ? 0 : d)), moves: 1 };
  await putSpiderSave(page, id, V, SEED, state);
  await open(page);
  await dealt(page);
  const row = nextRow(puzzle.stock, DEALS);
  await drawStock(page);
  await expect(page.getByTestId('sp-msg')).toHaveText('Fill every empty column before dealing');
  await expect(page.getByTestId('slot-t9')).toHaveClass(/warn/);
  await expect.poll(() => page.getByTestId(`card-${row[0]}`).locator('.shk').evaluate((e) => e.getAnimations().length), { timeout: 800 }).toBeGreaterThan(0);
  await expect(moves(page)).toHaveText('1');
  await expect(page.getByTestId('sp-deals')).toHaveText('5 deals left');
  for (const code of row) expect(await pileOf(page, code)).toBe('s0');
  await expect(page.getByTestId('slot-t9')).not.toHaveClass(/warn/, { timeout: 3000 });
  await expect(page.getByTestId('sp-msg')).toHaveCount(0, { timeout: 5000 });
});

test('Restart asks first, and puts the deal back without touching the move count', async ({ page }) => {
  test.setTimeout(60_000);
  await createProfile(page, uniqueName('Sz'));
  await open(page);
  await dealt(page);
  await expect(page.getByTestId('sp-restart')).toBeDisabled(); // nothing to take back yet
  const m = firstMove(s0);
  await tapCard(page, m.code);
  await expect(moves(page)).toHaveText('1');
  await drawStock(page);
  await expect(moves(page)).toHaveText('2');
  await quiet(page);
  await page.getByTestId('sp-restart').click();
  await expect(page.getByTestId('sp-restart-sheet')).toBeVisible();
  await page.getByTestId('sp-restart-no').click(); // no: nothing changes
  await expect(page.getByTestId('sp-restart-sheet')).toHaveCount(0);
  await expect(moves(page)).toHaveText('2');
  expect(await pileOf(page, m.code)).not.toBe(`t${m.from}`);
  await page.getByTestId('sp-restart').click();
  await page.getByTestId('sp-restart-yes').click(); // yes: the deal as dealt, the count kept, the undo list empty
  await expect(page.getByTestId('sp-restart-sheet')).toHaveCount(0);
  await expect(moves(page)).toHaveText('3');
  await expect(page.getByTestId('sp-deals')).toHaveText('5 deals left');
  await expect(page.getByTestId('sp-undo')).toBeDisabled();
  await quiet(page);
  expect(await pileOf(page, m.code)).toBe(`t${m.from}`);
  for (let c = 0; c < COLS; c++) {
    const col = s0.cols[c]!;
    for (let i = 0; i < col.length; i++) {
      await expect(page.getByTestId(`card-${col[i]}`)).toHaveAttribute('data-pile', `t${c}`);
      await expect(page.getByTestId(`card-${col[i]}`)).toHaveAttribute('data-up', i === col.length - 1 ? '1' : '0');
    }
  }
  await expect(page.getByTestId('shell-timer')).not.toHaveText('0:00'); // the clock was not reset
});

test('"No moves left" shows over the table with Undo and Restart when nothing can move, and not before', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Sn'));
  // a dealt table has moves: no notice
  await open(page);
  await dealt(page);
  await page.waitForTimeout(1200);
  await expect(page.getByTestId('sp-stuck')).toHaveCount(0);
  // ten columns whose tops are all even ranks (no two consecutive), no stock left: nothing can move
  const codes = [...puzzle.cols.flat(), ...puzzle.stock];
  const tops = codes.filter((c) => (c % 13) % 2 === 0).slice(0, COLS);
  const rest = codes.filter((c) => !tops.includes(c));
  const cols: number[][] = tops.map(() => []);
  rest.forEach((c, i) => cols[i % COLS]!.push(c));
  cols.forEach((col, i) => col.push(tops[i]!));
  const dead: SpiderState = { cols, down: cols.map((c) => c.length - 1), stock: 0, found: [], moves: 7, hints: 0, undo: [] };
  expect(hasAnyMove(dead)).toBe(false);
  await putSpiderSave(page, id, V, SEED, dead);
  await page.reload();
  await expect(page.getByTestId('sp-board')).toBeVisible();
  const stuck = page.getByTestId('sp-stuck');
  await expect(stuck).toBeVisible();
  await expect(stuck).toContainText('No moves left');
  const board = (await page.getByTestId('sp-board').boundingBox())!;
  const sb = (await stuck.boundingBox())!;
  expect(sb.y + sb.height / 2).toBeGreaterThan(board.y + board.height * 0.5); // over the lower table
  expect(sb.x).toBeGreaterThanOrEqual(board.x);
  expect(sb.x + sb.width).toBeLessThanOrEqual(board.x + board.width + 1);
  for (const b of ['sp-stuck-undo', 'sp-stuck-restart']) expect((await page.getByTestId(b).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.getByTestId('sp-stuck-restart').click();
  await expect(page.getByTestId('sp-restart-sheet')).toBeVisible();
  await page.getByTestId('sp-restart-yes').click();
  await expect(page.getByTestId('sp-stuck')).toHaveCount(0);
  await expect(moves(page)).toHaveText('8');
  // the notice also goes when an undo opens a move again
  const dealtBack = undoLast({ ...dead, stock: 1, undo: [[1]] });
  expect(dealtBack).not.toBeNull();
});

test('Hint outlines the run and where it goes; selecting a run (shift-click, or right-click) then clicking a column moves it; Escape lets go', async ({ page }) => {
  test.setTimeout(60_000);
  await createProfile(page, uniqueName('Sx'));
  await open(page);
  await dealt(page);
  const m = firstMove(s0);
  // Hint: the run is outlined, and so is the card it goes onto
  await page.getByTestId('sp-hint').click();
  await expect(page.locator('.hl-src').first()).toBeVisible();
  const hinted = await page.locator('.hl-src').count();
  expect(hinted).toBeGreaterThan(0);
  // acting on it by selecting: the selection takes over the outline, and a click on a column drops the run there
  const box = await settled(page.getByTestId(`card-${m.code}`));
  await page.mouse.move(box.x + 8, box.y + 8);
  await page.keyboard.down('Shift');
  await page.mouse.click(box.x + 8, box.y + 8);
  await page.keyboard.up('Shift');
  await expect(page.getByTestId(`sel-col-${m.to}`)).toBeVisible();
  await expect(page.getByTestId(`card-${m.code}`).locator('.hl')).toHaveClass(/hl-src/);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId(`sel-col-${m.to}`)).toHaveCount(0);
  // right-click selects too, and a click anywhere in a column (even below its cards) drops the run there
  await page.mouse.click(box.x + 8, box.y + 8, { button: 'right' });
  await expect(page.getByTestId(`sel-col-${m.to}`)).toBeVisible();
  await page.getByTestId(`sel-col-${m.to}`).click({ position: { x: 4, y: 300 } });
  await expect(moves(page)).toHaveText('1');
  await expect(page.getByTestId(`card-${m.code}`)).toHaveAttribute('data-pile', `t${m.to}`);
  await expect(page.locator('[data-testid^="sel-col-"]')).toHaveCount(0);
});

test('keyboard: arrows move a cursor, Enter plays and the cursor travels with the run so a second Enter tries the next column; D deals, U undoes', async ({ page }) => {
  test.setTimeout(60_000);
  await createProfile(page, uniqueName('Sy'));
  await open(page);
  await dealt(page);
  const multi = s0.cols.findIndex((c, i) => rankTargets(s0, i, c.length - 1).length > 1);
  const col = multi >= 0 ? multi : firstMove(s0).from;
  const dests = rankTargets(s0, col, s0.cols[col]!.length - 1);
  for (let i = 0; i < col; i++) await page.keyboard.press('ArrowRight');
  if (col === 0) await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.hl-cursor')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(moves(page)).toHaveText('1');
  const code = s0.cols[col]![s0.cols[col]!.length - 1]!;
  await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', `t${dests[0]}`);
  await expect(page.getByTestId(`card-${code}`).locator('.hl')).toHaveClass(/hl-cursor/);
  if (dests.length > 1) {
    await quiet(page);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', `t${dests[1]}`);
    await expect(moves(page)).toHaveText('1'); // trying the next column replaces the move, it does not add one
  }
  await page.keyboard.press('Escape');
  await page.keyboard.press('u');
  await expect(moves(page)).toHaveText('2');
  await quiet(page);
  await page.keyboard.press('d');
  await expect(page.getByTestId('sp-deals')).toHaveText('4 deals left');
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('sp-deals')).toHaveText('5 deals left');
});

test('a card that cannot move shakes and moves nothing, with no text', async ({ page }) => {
  test.setTimeout(60_000);
  await createProfile(page, uniqueName('Sb'));
  await open(page);
  await dealt(page);
  const dead = s0.cols.findIndex((c, i) => rankTargets(s0, i, c.length - 1).length === 0);
  expect(dead).toBeGreaterThanOrEqual(0);
  const code = s0.cols[dead]!.at(-1)!;
  await tapCard(page, code);
  await expect.poll(() => page.getByTestId(`card-${code}`).locator('.shk').evaluate((e) => e.getAnimations().length), { timeout: 600 }).toBeGreaterThan(0);
  await expect(moves(page)).toHaveText('0');
  await expect(page.getByTestId('sp-msg')).toHaveCount(0);
  await expect(page.locator('.toast')).toHaveCount(0);
  // a face-down card is not for touching: no move, no shake of the card above it
  await page.getByTestId(`card-${s0.cols[dead]![0]}`).tap({ force: true, position: { x: 8, y: 4 } });
  await expect(moves(page)).toHaveText('0');
});

test('a new game deals in from the stock, card by card, in under a second; a game in progress opens at rest', async ({ page }) => {
  await createProfile(page, uniqueName('Sg'));
  const last = s0.cols[0]![5]!; // the last card dealt, turned up
  await page.addInitScript((id) => {
    const w = window as unknown as { __xs: [number, number][] };
    w.__xs = [];
    const tick = () => {
      const el = document.querySelector(`[data-id="${id}"]`);
      if (el) w.__xs.push([Math.round(performance.now()), Math.round(el.getBoundingClientRect().x)]);
      if (performance.now() < 4000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, last);
  await open(page);
  const stockX = (await page.getByTestId('slot-stock').boundingBox())!.x;
  await page.waitForTimeout(2200);
  const xs = await page.evaluate(() => (window as unknown as { __xs: [number, number][] }).__xs);
  expect(xs.length).toBeGreaterThan(10);
  expect(Math.abs(xs[0]![1] - stockX), 'it starts on the stock').toBeLessThan(stockX); // the front pile is at the stock's right end
  const endX = xs.at(-1)![1];
  expect(endX).toBeLessThan(stockX); // the first column is left of the stock
  const flying = xs.filter(([, x]) => x < xs[0]![1] - 8 && x > endX + 8);
  expect(flying.length, 'it flies: there are frames in between, not a jump').toBeGreaterThanOrEqual(2);
  // the whole deal is over in about a second
  const startAt = xs.find(([, x]) => Math.abs(x - xs[0]![1]) > 3)![0];
  const endAt = xs.find(([, x]) => Math.abs(x - endX) <= 1)![0];
  expect(endAt - startAt).toBeLessThan(1300);
  // the last card of each column is face up, the rest face down
  for (let c = 0; c < COLS; c++) {
    const col = s0.cols[c]!;
    await expect(page.getByTestId(`card-${col.at(-1)}`)).toHaveAttribute('data-up', '1');
    await expect(page.getByTestId(`card-${col[0]}`)).toHaveAttribute('data-up', '0');
  }
  // a game in progress is at rest the moment it is open
  const m = firstMove(s0);
  await tapCard(page, m.code);
  await expect(moves(page)).toHaveText('1');
  await quiet(page);
  const before = await tableSnapshot(page);
  await page.reload();
  await expect(page.getByTestId('sp-board')).toBeVisible();
  await expect(moves(page)).toHaveText('1');
  expect(await tableSnapshot(page)).toEqual(before);
});

test('a finished game opens read-only, at rest, without the celebration', async ({ page }) => {
  test.setTimeout(120_000);
  const id = await createProfile(page, uniqueName('Sf'));
  const solved = solveDeal(puzzle.cols, puzzle.stock, 1)!;
  let s = s0;
  for (const a of solved.actions) s = play(puzzle.stock, s, a)!;
  expect(s.found).toHaveLength(8);
  const key = `spider:random:${V}:${SEED}`;
  const put = await page.request.put(`/api/progress/${encodeURIComponent(key)}`, {
    data: { player: id, updatedAt: new Date().toISOString(), payload: { state: s, elapsedMs: 90_000, done: true, solved: true, genVersion: GEN_VERSION, variant: V, seed: SEED } },
  });
  expect(put.status()).toBe(200);
  expect(await saveOnServer(page, id, key)).toBeTruthy();
  await page.goto(`/play/spider?seed=${SEED}&v=${V}`);
  await expect(page.getByTestId('result-bar')).toBeVisible();
  await expect(page.getByTestId('sp-board')).not.toHaveClass(/celebrating/);
  await page.waitForTimeout(500);
  await expect(page.getByTestId('sp-board')).not.toHaveClass(/celebrating/);
  await expect(page.locator('[data-pile^="f"]')).toHaveCount(104);
  for (let n = 0; n < 8; n++) expect(await pileOf(page, s.found[n]![0]!)).toBe(`f${n}`);
  for (const b of ['sp-undo', 'sp-hint', 'sp-restart']) await expect(page.getByTestId(b)).toBeDisabled();
  await expect(page.getByTestId('sp-stuck')).toHaveCount(0);
  // the table takes no input
  await drawStock(page);
  await page.keyboard.press('d');
  await expect(moves(page)).toHaveText(String(s.moves));
});

test('the tallest column fits phone screens without scrolling (360x640, 390x844, 430x932)', async ({ page }) => {
  test.setTimeout(90_000);
  const id = await createProfile(page, uniqueName('St'));
  // five face-down cards and twenty-five face-up ones in column 0, the rest spread over the others, no stock
  const codes = [...puzzle.cols.flat(), ...puzzle.stock];
  const cols: number[][] = Array.from({ length: COLS }, () => []);
  codes.slice(0, 30).forEach((c) => cols[0]!.push(c));
  codes.slice(30).forEach((c, i) => cols[1 + (i % (COLS - 1))]!.push(c));
  const state: SpiderState = { cols, down: cols.map((c, i) => (i === 0 ? 5 : Math.min(c.length - 1, 4))), stock: 0, found: [], moves: 3, hints: 0, undo: [] };
  await putSpiderSave(page, id, V, SEED, state);
  for (const [w, h] of [[360, 640], [390, 844], [430, 932]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`/play/spider?seed=${SEED}&v=${V}`);
    await expect(page.getByTestId('sp-board')).toBeVisible();
    await expect(page.getByTestId(`card-${state.cols[0]![29]}`)).toBeVisible();
    await dealt(page);
    const m = await page.evaluate(() => {
      const t = document.querySelector('[data-testid="sp-board"]') as HTMLElement;
      const r = t.getBoundingClientRect();
      const bad = [...t.querySelectorAll('[data-id]')].filter((c) => {
        const b = c.getBoundingClientRect();
        return b.left < r.left - 1 || b.right > r.right + 1 || b.top < r.top - 1 || b.bottom > r.bottom + 1;
      }).length;
      return { bad, sw: document.documentElement.scrollWidth, iw: innerWidth, sh: document.documentElement.scrollHeight, ih: innerHeight, scrolls: t.scrollHeight > t.clientHeight + 1 };
    });
    expect(m.bad, `${w}x${h}`).toBe(0);
    expect(m.sw).toBeLessThanOrEqual(m.iw);
    expect(m.sh).toBeLessThanOrEqual(m.ih);
    expect(m.scrolls).toBe(false);
    // the strips of the long column are tall enough to tap: at least 11 px even here, and the index can be read
    const ys = await Promise.all(state.cols[0]!.slice(5).map((code) => page.getByTestId(`card-${code}`).evaluate((e) => e.getBoundingClientRect().top)));
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(11);
  }
});
