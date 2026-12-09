import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { centreOf, dragTo, drawStock, freshProfile, gapIn, launches, pileOf, putSpiderSave, quiet, settled, spiderPuzzle, tableSnapshot, tapCard, tapTwice, timedCase, upTimes, watchLaunches, watchShakes, watchUps, shakes } from './cards';
import { createProfile, saveOnServer, uniqueName } from './helpers';
import { GEN_VERSION } from './spiderdeal';
import { COLS, DEALS, RUN, canProgress, hasAnyMove, initialState, nextRow, play, rankTargets, topRunLen, undoLast } from '../games/spider/rules.ts';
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

/** What the table must show for a state: card id -> "pile:idx:up" (the engine's data-pile, data-idx and data-up). */
function expectedCards(s: SpiderState, stock: readonly number[]): Record<string, string> {
  const out: Record<string, string> = {};
  s.cols.forEach((col, c) => col.forEach((code, i) => (out[code] = `t${c}:${i}:${i >= s.down[c]! ? 1 : 0}`)));
  s.found.forEach((run, n) => run.forEach((code, k) => (out[code] = `f${n}:${RUN - 1 - k}:1`)));
  for (let chunk = DEALS - s.stock; chunk < DEALS; chunk++) for (let i = 0; i < COLS; i++) out[stock[chunk * COLS + i]!] = `s${chunk}:${i}:0`;
  return out;
}
/** Every one of the 104 cards is where the model says, and face up or down as it says (not just the move counter). */
async function expectBoard(page: Page, s: SpiderState, stock: readonly number[]) {
  const got = await page.evaluate(() => {
    const o: Record<string, string> = {};
    for (const e of Array.from(document.querySelectorAll('[data-id]'))) o[e.getAttribute('data-id')!] = `${e.getAttribute('data-pile')}:${e.getAttribute('data-idx')}:${e.getAttribute('data-up')}`;
    return o;
  });
  expect(got).toEqual(expectedCards(s, stock));
}

type Did = 'deal' | 'tap' | 'cycle' | 'drag';
/** Make one solver action through the UI. `last` is the previous action's moved card and how it was made: a tap on that very card would cycle, so it is dragged. */
async function doAction(page: Page, s: SpiderState, stock: number[], a: Action, n: number, last: { head: number; how: Did } | null): Promise<{ how: Did; head: number }> {
  await quiet(page);
  if (a.kind === 'deal') {
    await drawStock(page);
    return { how: 'deal', head: -1 };
  }
  const code = s.cols[a.from]![a.idx]!;
  const sameCard = last !== null && last.head === code && (last.how === 'tap' || last.how === 'cycle');
  const dests = rankTargets(s, a.from, a.idx);
  const k = dests.indexOf(a.to);
  expect(k, `column ${a.to} is offered for ${a.from}:${a.idx}`).toBeGreaterThanOrEqual(0);
  const completes = (t: number) => play(stock, s, { kind: 'move', from: a.from, idx: a.idx, to: t })!.found.length > s.found.length;
  // a tap within 16 px of the previous tap, soon after it, is read as a double tap and ignored (by design): tapCard waits that out
  // when (and only when) this tap lands that close, so a move that uncovers a card at the same corner can be tapped next
  // no Escape here: anything but a repeat tap on the card just moved ends the tap cycle by itself, and that is what this exercises
  if (k === 0 && n % 5 !== 4 && !sameCard) {
    await tapCard(page, code);
    return { how: 'tap', head: code };
  }
  if (k === 1 && !completes(dests[0]!) && n % 3 !== 0 && !sameCard) {
    await tapCard(page, code); // it goes to the first choice,
    await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', `t${dests[0]}`);
    await tapCard(page, code, { again: true }); // and tapping it again sends it to the next one
    return { how: 'cycle', head: code };
  }
  const t = await columnTarget(page, s, a.to);
  await dragTo(page, code, t.x, t.y);
  return { how: 'drag', head: code };
}

/** After a move that finishes a run: the Ace was seen landing on its column, rested there, and only then flew to its place. */
function expectTwoSteps(seq: [number, string][], a: Action, place: number) {
  expect(seq.length, `the Ace changed pile ${JSON.stringify(seq)}`).toBeGreaterThanOrEqual(3);
  expect(seq.at(-1)![1]).toBe(`f${place}`);
  // the column it landed on: the move's destination (a deal lands it on the column the row's card was dealt to)
  if (a.kind === 'move') expect(seq.at(-2)![1]).toBe(`t${a.to}`);
  else expect(seq.at(-2)![1]).toMatch(/^t\d$/);
  expect(seq.at(-1)![0] - seq.at(-2)![0], 'it rested on the column before the run flew').toBeGreaterThanOrEqual(150);
}

/** Follow the solver's line through the real UI for `count` actions (all of it when omitted), checking every card after every action. */
async function followLine(page: Page, variant: string, seed: number, count = Infinity) {
  const p = spiderPuzzle(variant, seed);
  const suits = variant === 's1' ? 1 : variant === 's2' ? 2 : 4;
  const line = solveDeal(p.cols, p.stock, suits);
  expect(line, `${variant} ${seed} is winnable`).not.toBeNull();
  let s = initialState(p.cols);
  let last: { head: number; how: Did } | null = null;
  const did: Record<Did, number> = { deal: 0, tap: 0, cycle: 0, drag: 0 };
  const todo = line!.actions.slice(0, count);
  for (let i = 0; i < todo.length; i++) {
    const a = todo[i]!;
    await quiet(page);
    await expectBoard(page, s, p.stock);
    const r = await doAction(page, s, p.stock, a, i, last);
    last = r;
    did[r.how]++;
    const before = s;
    s = play(p.stock, s, a)!;
    await expect(moves(page)).toHaveText(String(s.moves));
    // a finished run lands first and flies a moment later: the table is not at rest in between, whatever quiet() says
    if (s.found.length > before.found.length) await expect(page.getByTestId(`card-${s.found.at(-1)!.at(-1)}`)).toHaveAttribute('data-pile', `f${before.found.length}`, { timeout: 10_000 });
  }
  await quiet(page);
  await expectBoard(page, s, p.stock);
  return { s, did };
}

test('plays a 1-suit deal to the completion sheet by tapping and dragging; a reload mid-game restores the table; each finished run lands, rests, then flies to its place', async ({ page }) => {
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
  const did: Record<Did, number> = { deal: 0, tap: 0, cycle: 0, drag: 0 };
  const half = Math.floor(actions.length / 2);
  let last: { head: number; how: Did } | null = null;
  let closing = 0;
  let runs = 0;
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i]!;
    const next = play(puzzle.stock, s, a)!;
    const completes = next.found.length > s.found.length;
    const ace = completes ? next.found.at(-1)!.at(-1)! : -1;
    await quiet(page);
    await expectBoard(page, s, puzzle.stock); // every card, before every action (not only the move counter)
    if (completes) await watchPile(page, ace);
    const t0 = Date.now();
    const r = await doAction(page, s, puzzle.stock, a, i, last);
    last = r;
    did[r.how]++;
    const before = s;
    s = next;
    await expect(moves(page)).toHaveText(String(s.moves));
    if (i === actions.length - 1) closing = t0;
    if (completes) {
      await expect(page.getByTestId(`card-${ace}`)).toHaveAttribute('data-pile', `f${before.found.length}`, { timeout: 10_000 });
      await quiet(page);
      const { seq } = await pileSeq(page);
      expectTwoSteps(seq, a, before.found.length);
      runs++;
      if (runs === 1) {
        // all thirteen are there, King on top, on one spot
        const run = s.found[0]!;
        expect(run).toHaveLength(RUN);
        for (const code of run) await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', 'f0');
        const zs = await Promise.all(run.map((code) => page.getByTestId(`card-${code}`).evaluate((e) => Number((e as HTMLElement).style.zIndex))));
        expect(zs[0]).toBe(Math.max(...zs));
        const boxes = await Promise.all(run.map((code) => settled(page.getByTestId(`card-${code}`))));
        expect(new Set(boxes.map((b) => `${Math.round(b.x)},${Math.round(b.y)}`)).size).toBe(1);
      }
    }
    if (i === half) {
      await quiet(page);
      const snap = await tableSnapshot(page);
      await page.reload();
      await expect(page.getByTestId('sp-board')).toBeVisible();
      await expect(moves(page)).toHaveText(String(s.moves));
      await page.waitForTimeout(250);
      expect(await tableSnapshot(page)).toEqual(snap); // the save restored exactly, at rest at once
      await expectBoard(page, s, puzzle.stock);
    }
  }
  expect(s.found).toHaveLength(8);
  expect(runs).toBe(8);
  expect(did.deal).toBeGreaterThan(0);
  expect(did.tap).toBeGreaterThan(0);
  expect(did.cycle, 'a tap on the card just moved sends it to the next column').toBeGreaterThan(0);
  expect(did.drag).toBeGreaterThan(0);

  // the closing sequence: the last run flies, the cards fall, then the sheet: about 3.2 s after the last move
  await expect(page.getByTestId('sp-board')).toHaveClass(/celebrating/, { timeout: 12_000 });
  await expect(page.getByTestId('done-sheet')).toBeVisible({ timeout: 15_000 });
  expect(Date.now() - closing, 'the closing sequence is about 3.2 s; CI gets three times that').toBeLessThan(20_000);
  await expect(page.getByTestId('done-sheet')).toContainText('Solved!');
  await expect(page.getByTestId('done-sheet')).toContainText(String(s.moves));
  await expect(page.getByTestId('done-time')).toBeVisible();
  // every finished run ends on its own foundation place
  for (let n = 0; n < 8; n++) for (const code of s.found[n]!) expect(await pileOf(page, code)).toBe(`f${n}`);
});

// 2 and 4 suits through the UI, upright phone, phone on its side, desktop: the solver's line, taps and drags, every card checked after every action
for (const [v, seed, w, h] of [['s2', 31007, 390, 844], ['s4', 31007, 390, 844], ['s4', 31007, 844, 390], ['s2', 31007, 1280, 800]] as const) {
  test(`${v} at ${w}x${h}: the solver's line through the UI, every card where the rules put it`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: w, height: h });
    await createProfile(page, uniqueName('Sl'));
    await page.goto(`/play/spider?seed=${seed}&v=${v}`);
    await expect(page.getByTestId('sp-board')).toBeVisible();
    await page.waitForTimeout(1500);
    const p = spiderPuzzle(v, seed);
    const line = solveDeal(p.cols, p.stock, v === 's2' ? 2 : 4)!;
    // far enough to include the first deal (and the table that follows it)
    const count = Math.max(40, line.actions.findIndex((a) => a.kind === 'deal') + 8);
    const { s, did } = await followLine(page, v, seed, count);
    expect(did.deal + did.tap + did.drag + did.cycle).toBe(count);
    expect(did.deal).toBeGreaterThanOrEqual(1);
    expect(s.moves).toBeGreaterThanOrEqual(count);
    // nothing is outside the table at the end of it
    const out = await page.getByTestId('sp-board').evaluate((el) => {
      const b = el.getBoundingClientRect();
      return Array.from(el.querySelectorAll('[data-id]')).filter((c) => { const q = c.getBoundingClientRect(); return q.left < b.left - 1 || q.right > b.right + 1 || q.top < b.top - 1 || q.bottom > b.bottom + 1; }).length;
    });
    expect(out).toBe(0);
  });
}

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
  await watchLaunches(page);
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
  // ten cards, about 45 ms apart: read from the delays the flights were created with, which no busy machine can stretch
  const runs = await launches(page);
  expect(runs[row[0]!]![0]).toBeDefined();
  expect(runs[row[COLS - 1]!]![0]! - runs[row[0]!]![0]!).toBeGreaterThan(250);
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
  await watchShakes(page);
  await drawStock(page);
  await expect(page.getByTestId('sp-msg')).toHaveText('Fill every empty column before dealing');
  await expect(page.getByTestId('slot-t9')).toHaveClass(/warn/);
  await expect.poll(() => shakes(page, row[0]!)).toBeGreaterThan(0);
  await expect(moves(page)).toHaveText('1');
  await expect(page.getByTestId('sp-deals')).toHaveText('5 deals left');
  for (const code of row) expect(await pileOf(page, code)).toBe('s0');
  await expect(page.getByTestId('slot-t9')).not.toHaveClass(/warn/, { timeout: 10_000 });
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
  await expect(stuck).toContainText('No useful moves left');
  const board = (await page.getByTestId('sp-board').boundingBox())!;
  const sb = (await stuck.boundingBox())!;
  expect(sb.y + sb.height / 2).toBeGreaterThan(board.y + board.height * 0.5); // over the lower table
  expect(sb.x).toBeGreaterThanOrEqual(board.x);
  expect(sb.x + sb.width).toBeLessThanOrEqual(board.x + board.width + 1);
  for (const b of ['sp-stuck-undo', 'sp-stuck-restart', 'sp-stuck-close']) expect((await page.getByTestId(b).boundingBox())!.height).toBeGreaterThanOrEqual(36);
  await page.getByTestId('sp-stuck-restart').click();
  await expect(page.getByTestId('sp-restart-sheet')).toBeVisible();
  await page.getByTestId('sp-restart-yes').click();
  await expect(page.getByTestId('sp-stuck')).toHaveCount(0);
  await expect(moves(page)).toHaveText('8');
});

/** The dead table of the test above, so the notice can be looked at on any screen. */
function deadTable(): SpiderState {
  const codes = [...puzzle.cols.flat(), ...puzzle.stock];
  const tops = codes.filter((c) => (c % 13) % 2 === 0).slice(0, COLS);
  const rest = codes.filter((c) => !tops.includes(c));
  const cols: number[][] = tops.map(() => []);
  rest.forEach((c, i) => cols[i % COLS]!.push(c));
  cols.forEach((col, i) => col.push(tops[i]!));
  return { cols, down: cols.map((c) => c.length - 1), stock: 0, found: [], moves: 7, hints: 0, undo: [] };
}

for (const [w, h, rows] of [
  [844, 390, 1],
  [667, 375, 1],
  [768, 1024, 1],
  [568, 320, 2], // its rail leaves a 500 px felt: two rows, never three
  [390, 844, 2],
  [375, 667, 2],
  [360, 640, 2],
  [344, 640, 2],
  [320, 568, 2],
] as const) {
  test(`the "No useful moves left" notice at ${w}x${h} keeps to ${rows === 1 ? 'one row' : 'two rows'}, every part inside the pill`, async ({ page }) => {
    test.setTimeout(60_000);
    const id = await createProfile(page, uniqueName('Sv'));
    await page.setViewportSize({ width: w, height: h });
    await open(page);
    await putSpiderSave(page, id, V, SEED, deadTable());
    await page.reload();
    await expect(page.getByTestId('sp-board')).toBeVisible();
    const stuck = page.getByTestId('sp-stuck');
    await expect(stuck).toBeVisible();
    await page.waitForTimeout(400); // the rise animation
    const pill = (await stuck.boundingBox())!;
    const board = (await page.getByTestId('sp-board').boundingBox())!;
    expect(pill.x).toBeGreaterThanOrEqual(board.x);
    expect(pill.x + pill.width).toBeLessThanOrEqual(board.x + board.width + 1);
    const tops: number[] = [];
    for (const part of [stuck.locator('.what'), ...['undo', 'restart', 'new', 'close'].map((b) => page.getByTestId(`sp-stuck-${b}`))]) {
      const b = (await part.boundingBox())!;
      expect(b.x, 'inside the pill, left').toBeGreaterThanOrEqual(pill.x);
      expect(b.x + b.width, 'inside the pill, right').toBeLessThanOrEqual(pill.x + pill.width + 0.5);
      expect(b.y, 'inside the pill, top').toBeGreaterThanOrEqual(pill.y - 0.5);
      expect(b.y + b.height, 'inside the pill, bottom').toBeLessThanOrEqual(pill.y + pill.height + 0.5);
      const mid = b.y + b.height / 2;
      if (!tops.some((t) => Math.abs(t - mid) < 12)) tops.push(mid);
    }
    expect(tops.length, 'rows of the notice').toBe(rows);
    // each label (its icon and its word together) keeps 5 px inside its button on both sides, down to a 320 px phone
    const tight = await page.evaluate(() =>
      ['undo', 'restart', 'new'].flatMap((b) => {
        const btn = document.querySelector(`[data-testid="sp-stuck-${b}"]`)!;
        const r = btn.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(btn);
        const c = range.getBoundingClientRect();
        const left = c.left - r.left;
        const right = r.right - c.right;
        return left < 5 || right < 5 ? [`${b}: ${Math.round(left * 10) / 10}px left, ${Math.round(right * 10) / 10}px right`] : [];
      }),
    );
    expect(tight, 'the labels keep 5 px each side inside their buttons').toEqual([]);
  });
}

test('the notice goes when Undo gives the table a move that matters again', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Su'));
  // c0: 8 7 (the 7 came from c1, where it sat on a face-down card that its going turned up: a king, which has no move)
  // every other column ends in a king, or a 4: no card can move, no deal is left
  const dead = craft(puzzle, [{ values: [7, 6] }, ...KINGS(8), { values: [3] }]);
  // the move that made this table: the 7 went from column 1 to column 0 and turned the card under it
  const before: SpiderState = { ...dead, undo: [[0, 1, 1, 0, 1, -1]] };
  expect(hasAnyMove(before)).toBe(false);
  const reopened = undoLast(before);
  expect(reopened, 'Undo of that move is valid').not.toBeNull();
  expect(hasAnyMove(reopened!), 'and puts a move on the table').toBe(true);
  expect(canProgress(reopened!), 'a move that turns a card over').toBe(true);
  await openState(page, id, V, SEED, before);
  await expect(page.getByTestId('sp-stuck')).toBeVisible({ timeout: 8000 });
  await page.getByTestId('sp-stuck-undo').click();
  await expect(moves(page)).toHaveText(String(before.moves + 1));
  await expect(page.getByTestId('sp-stuck')).toHaveCount(0);
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('sp-stuck')).toHaveCount(0);
});

test('a table where moves exist but none can ever matter gets the notice: a card that only shuffles between two columns is not a move', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Sw'));
  // a 7 that can sit on either of two 8s for ever, and nothing else: hasAnyMove says yes, canProgress says no
  // (the 7 and both 8s each stand on a face-up king, so nothing ever turns over, and no column ever empties)
  const st = craft(puzzle, [{ values: [12, 6], fill: false }, { values: [12, 7], fill: false }, { values: [12, 7], fill: false }, ...KINGS(5), { values: [3] }, { values: [3] }]);
  expect(hasAnyMove(st)).toBe(true);
  expect(canProgress(st)).toBe(false);
  await openState(page, id, V, SEED, st);
  await expect(page.getByTestId('sp-stuck')).toBeVisible({ timeout: 8000 });
  await expect(page.getByTestId('sp-stuck')).toContainText('No useful moves left');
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
  await page.keyboard.press('ArrowLeft'); // the first arrow lands on column 0, whichever arrow it is
  for (let i = 0; i < col; i++) await page.keyboard.press('ArrowRight');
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
  await watchShakes(page);
  await tapCard(page, code);
  await expect.poll(() => shakes(page, code)).toBeGreaterThan(0);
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
    const w = window as unknown as { __xs: [number, number][]; __fl: [number, number][] };
    w.__xs = [];
    w.__fl = []; // [delay, duration] of every flight the card is started on: the animation's own timeline
    document.addEventListener(
      'transitionrun',
      (e) => {
        const el = e.target as HTMLElement;
        if (e.propertyName !== 'transform' || el.dataset?.id !== String(id)) return;
        const t = el.getAnimations().find((a) => (a as CSSTransition).transitionProperty === 'transform')?.effect?.getComputedTiming();
        if (t) w.__fl.push([Number(t.delay), Number(t.duration)]);
      },
      true,
    );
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
  // it flies (a transition with a duration, not a jump) and the whole deal is over in about a second: read from the flight's own
  // delay and duration, not from frames a busy machine may not draw
  const fl = await page.evaluate(() => (window as unknown as { __fl: [number, number][] }).__fl);
  expect(fl.length, 'the last card was sent on a flight').toBeGreaterThan(0);
  const [delay, duration] = fl[0]!;
  expect(duration, 'a glide, not a jump').toBeGreaterThan(100);
  expect(delay + duration, 'the deal-in takes about a second').toBeLessThan(1300);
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
  // a watcher from the first frame: the table must never celebrate (a retrying expect would simply wait the celebration out)
  await page.addInitScript(() => {
    const w = window as unknown as { __cel: number };
    w.__cel = 0;
    const look = () => {
      if (document.querySelector('.celebrating')) w.__cel++;
    };
    new MutationObserver(look).observe(document, { subtree: true, attributes: true, childList: true, attributeFilter: ['class'] });
  });
  await page.goto(`/play/spider?seed=${SEED}&v=${V}`);
  await expect(page.getByTestId('result-bar')).toBeVisible();
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => (window as unknown as { __cel: number }).__cel), 'the table never celebrated').toBe(0);
  await expect(page.locator('[data-pile^="f"]')).toHaveCount(104);
  for (let n = 0; n < 8; n++) expect(await pileOf(page, s.found[n]![0]!)).toBe(`f${n}`);
  for (const b of ['sp-undo', 'sp-hint', 'sp-restart']) await expect(page.getByTestId(b)).toBeDisabled();
  await expect(page.getByTestId('sp-stuck')).toHaveCount(0);
  // the table takes no input: a tap on a card, the keys, a drag, and the table keeps no keyboard cursor
  const topCard = s.found[7]![0]!;
  await page.getByTestId(`card-${topCard}`).tap({ force: true });
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.keyboard.press('u');
  await page.waitForTimeout(300);
  await expect(page.locator('.hl-cursor')).toHaveCount(0);
  await expect(moves(page)).toHaveText(String(s.moves));
  for (let n = 0; n < 8; n++) expect(await pileOf(page, s.found[n]![0]!)).toBe(`f${n}`);
  await expect(page.getByTestId('sp-stuck')).toHaveCount(0);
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

// ---- the Spider fixes: one deal per tap, the hint worker, dimming, 2 and 4 suits, the dismissible notice ----

test('two taps on the stock in a row deal one row, and a held D key deals one row', async ({ page }) => {
  test.setTimeout(90_000);
  await timedCase('two taps on the stock', async () => {
    await freshProfile(page, 'Sd');
    await open(page);
    await dealt(page);
    const b = (await page.getByTestId('slot-stock').boundingBox())!;
    const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    const real = await tapTwice(page, at, at, 100);
    if (real > 450) return `the taps were ${Math.round(real)} ms apart, the row lands in about 700`; // the lock was over: a deliberate second deal
    await page.waitForTimeout(900);
    await expect(page.getByTestId('sp-deals')).toHaveText('4 deals left');
    return null;
  });
  await page.getByTestId('sp-undo').click();
  await quiet(page);
  await expect(page.getByTestId('sp-deals')).toHaveText('5 deals left');
  await page.keyboard.down('d');
  for (let i = 0; i < 4; i++) await page.keyboard.down('d'); // auto-repeat: keydown with repeat set
  await page.keyboard.up('d');
  await page.waitForTimeout(900);
  await expect(page.getByTestId('sp-deals')).toHaveText('4 deals left');
});

test('the stock is a labelled button; the finished-run count is read out; the bar buttons have plain names', async ({ page }) => {
  await createProfile(page, uniqueName('Sa'));
  await open(page);
  await dealt(page);
  await expect(page.getByRole('button', { name: 'Deal ten cards, 5 deals left' })).toBeAttached();
  await expect(page.getByTestId('sp-status')).toBeVisible();
  await expect(page.locator('.status .sr')).toHaveText('0 of 8 runs complete.');
  for (const [id, name] of [['sp-undo', 'Undo'], ['sp-hint', 'Hint'], ['sp-restart', 'Restart']] as const) {
    await expect(page.getByRole('button', { name })).toHaveAttribute('data-testid', id);
  }
});

test('Hint runs in a worker, and tapping the hinted card plays the hinted move', async ({ page }) => {
  test.setTimeout(60_000);
  await createProfile(page, uniqueName('Sh'));
  const workers: string[] = [];
  page.on('worker', (w) => workers.push(w.url()));
  await open(page);
  await dealt(page);
  await page.getByTestId('sp-hint').click();
  await expect(page.locator('.hl-src').first()).toBeVisible({ timeout: 15_000 });
  expect(workers.some((u) => u.includes('hint.worker'))).toBe(true);
  const hinted = await page.locator('.hl-src').first().evaluate((el) => el.closest('[data-id]')?.getAttribute('data-id') ?? '');
  const code = Number(hinted);
  // a hint that is a column move: tapping its card goes where the hint says (a deal hint outlines the stock instead)
  if (puzzle.stock.includes(code)) return;
  const dst = await page.locator('.hl-dst').first().evaluate((el) => el.closest('[data-id]')?.getAttribute('data-id') ?? el.closest('[data-testid]')?.getAttribute('data-testid') ?? '');
  await tapCard(page, code);
  await expect(moves(page)).toHaveText('1');
  if (/^\d+$/.test(dst)) {
    const dp = await page.getByTestId(`card-${dst}`).getAttribute('data-pile');
    await expect(page.getByTestId(`card-${code}`)).toHaveAttribute('data-pile', dp!);
  }
});

for (const [v, seed] of [['s2', 31007], ['s4', 31007]] as const) {
  test(`${v} at 390x844: the whole table is on screen, every face-up card shows rank and suit, the stock counts its deals`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await createProfile(page, uniqueName('Sv'));
    await page.goto(`/play/spider?seed=${seed}&v=${v}`);
    await expect(page.getByTestId('sp-board')).toBeVisible();
    await page.waitForTimeout(1500);
    await quiet(page);
    const r = await page.getByTestId('sp-board').evaluate((el) => {
      const b = el.getBoundingClientRect();
      const cards = Array.from(el.querySelectorAll('[data-id]'));
      return { n: cards.length, out: cards.filter((c) => { const q = c.getBoundingClientRect(); return q.left < b.left - 1 || q.right > b.right + 1 || q.top < b.top - 1 || q.bottom > b.bottom + 1; }).length };
    });
    expect(r).toEqual({ n: 104, out: 0 });
    await expect(page.getByTestId('sp-deals')).toHaveText('5 deals left');
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
  });
}

for (const [w, h] of [[390, 844], [844, 390]] as const) {
  test(`"No useful moves left" at ${w}x${h}: clear of the cards' indexes, never over the Restart sheet (its confirm button works), can be dismissed`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: w, height: h });
    const id = await createProfile(page, uniqueName('Sz'));
    const codes = [...puzzle.cols.flat(), ...puzzle.stock];
    const tops = codes.filter((c) => (c % 13) % 2 === 0).slice(0, COLS);
    const rest = codes.filter((c) => !tops.includes(c));
    const cols: number[][] = tops.map(() => []);
    rest.forEach((c, i) => cols[i % COLS]!.push(c));
    cols.forEach((col, i) => col.push(tops[i]!));
    const dead: SpiderState = { cols, down: cols.map((c) => c.length - 1), stock: 0, found: [], moves: 7, hints: 0, undo: [] };
    await putSpiderSave(page, id, V, SEED, dead);
    await open(page);
    const stuck = page.getByTestId('sp-stuck');
    await expect(stuck).toBeVisible({ timeout: 8000 });
    // no card's index (its top-left corner: rank and suit) is under the notice
    const hit = await page.evaluate(() => {
      const s = document.querySelector('[data-testid="sp-stuck"]')!.getBoundingClientRect();
      return Array.from(document.querySelectorAll('[data-id][data-up="1"]')).filter((c) => {
        const r = c.getBoundingClientRect();
        const band = Math.max(15, Math.min(34, Math.round(r.width * 0.3)));
        return r.left < s.right && r.left + r.width > s.left && r.top < s.bottom && r.top + band > s.top;
      }).length;
    });
    expect(hit, 'the notice covers no index').toBe(0);
    await page.getByTestId('sp-stuck-restart').click();
    await expect(page.getByTestId('sp-restart-sheet')).toBeVisible();
    await expect(stuck).toHaveCount(0); // hidden while a sheet is open
    await page.getByTestId('sp-restart-no').click();
    await expect(stuck).toBeVisible();
    await page.getByTestId('sp-stuck-restart').click();
    await page.getByTestId('sp-restart-yes').click({ timeout: 10_000 }); // Playwright refuses a click that something else would take
    await expect(moves(page)).toHaveText('8');
    // put the stuck table back and close the notice
    await putSpiderSave(page, id, V, SEED, dead);
    await page.reload();
    await expect(stuck).toBeVisible({ timeout: 8000 });
    await page.getByTestId('sp-stuck-close').click();
    await expect(stuck).toHaveCount(0);
  });
}

// ---- exact tables: a state built from values, saved, and opened ----

type Puz = ReturnType<typeof spiderPuzzle>;
/**
 * A whole 104-card state made from column specs given in VALUES (ace 0 ... king 12 in a one-suit deal). Each spec column is its
 * face-down filler cards (every card the spec does not name, shared out evenly) with the named cards face up on top, so the
 * only cards in play are the ones the spec names (`fill: false` keeps a column free of fillers). `null` is an empty column. `stockLeft` rows stay in the stock.
 */
function craft(p: Puz, spec: ({ values: number[]; fill?: boolean } | null)[], stockLeft = 0): SpiderState {
  const keep = new Set(p.stock.slice((DEALS - stockLeft) * COLS));
  const pool = new Map<number, number[]>();
  for (const c of [...p.cols.flat(), ...p.stock]) if (!keep.has(c)) pool.set(c % 13, [...(pool.get(c % 13) ?? []), c]);
  const take = (v: number): number => {
    const code = pool.get(v)?.pop();
    if (code === undefined) throw new Error(`no card of value ${v} left`);
    return code;
  };
  const named = spec.map((c) => (c ? c.values.map(take) : []));
  const rest = [...pool.values()].flat();
  const live = spec.map((c, i) => (c && c.fill !== false ? i : -1)).filter((i) => i >= 0);
  const filler = spec.map(() => [] as number[]);
  rest.forEach((c, i) => filler[live[i % live.length]!]!.push(c));
  const cols = spec.map((_, i) => [...filler[i]!, ...named[i]!]);
  return { cols, down: spec.map((c, i) => (c ? filler[i]!.length : 0)), stock: stockLeft, found: [], moves: 4, hints: 0, undo: [] };
}
const KINGS = (n: number) => Array.from({ length: n }, () => ({ values: [12] }));
/** Open a crafted state as this profile's random game. */
async function openState(page: Page, id: string, v: string, seed: number, state: SpiderState) {
  await putSpiderSave(page, id, v, seed, state);
  await page.goto(`/play/spider?seed=${seed}&v=${v}`);
  await expect(page.getByTestId('sp-board')).toBeVisible();
  await expect(moves(page)).toHaveText(String(state.moves));
  await page.waitForTimeout(250);
  await quiet(page);
}
const cardAt = (s: SpiderState, col: number, idx: number) => s.cols[col]![idx]!;

test('a tap that finishes a run, then a tap on the card it uncovers: the run stays on its place (the tap cycle ends with the run)', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Sc'));
  // c0: ... K Q J 10 9 8 7 6    c1: ... 5 4 3 2 A    c2 empty    c3..c9: a king each
  const st = craft(puzzle, [{ values: [12, 11, 10, 9, 8, 7, 6, 5] }, { values: [4, 3, 2, 1, 0] }, null, ...KINGS(7)]);
  const five = cardAt(st, 1, st.down[1]!);
  const dests = rankTargets(st, 1, st.down[1]!);
  expect(dests, 'the 5 may go on the 6 or to the empty column').toEqual([0, 2]);
  await openState(page, id, V, SEED, st);
  await expectBoard(page, st, puzzle.stock);
  const king = cardAt(st, 0, st.down[0]!);
  await tapCard(page, five);
  await expect(page.getByTestId(`card-${king}`)).toHaveAttribute('data-pile', 'f0', { timeout: 10_000 });
  await quiet(page);
  await expect(moves(page)).toHaveText(String(st.moves + 1));
  const done = play(puzzle.stock, st, { kind: 'move', from: 1, idx: st.down[1]!, to: 0 })!;
  await expectBoard(page, done, puzzle.stock);
  await expect(page.getByTestId('sp-score')).toHaveText(String(500 - done.moves + 100));
  // the card the run uncovered: tapping it is an ordinary tap, never "the same run again"
  const under = cardAt(done, 0, done.cols[0]!.length - 1);
  await tapCard(page, under);
  await page.waitForTimeout(500);
  await quiet(page);
  expect(await pileOf(page, king)).toBe('f0');
  expect(await pileOf(page, five)).toBe('f0');
  expect(Number(await moves(page).textContent())).toBeGreaterThanOrEqual(done.moves);
});

test('keyboard: Enter plays a move that finishes a run, the cursor lands on the card it uncovered, and Enter again does not take the run back', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Sj'));
  const st = craft(puzzle, [{ values: [12, 11, 10, 9, 8, 7, 6, 5] }, { values: [4, 3, 2, 1, 0] }, null, ...KINGS(7)]);
  await openState(page, id, V, SEED, st);
  const king = cardAt(st, 0, st.down[0]!);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowUp'); // from the ace up to the 5
  await page.keyboard.press('Enter');
  await expect(page.getByTestId(`card-${king}`)).toHaveAttribute('data-pile', 'f0', { timeout: 10_000 });
  await quiet(page);
  await expect(moves(page)).toHaveText(String(st.moves + 1));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  await quiet(page);
  expect(await pileOf(page, king)).toBe('f0');
  await expect(page.locator('[data-pile="f0"]')).toHaveCount(13);
});

test('a tap on a lower card of the run just moved moves that card, not the whole run again', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Sx'));
  // c0: 7 6   c1: 8   c2: 7   c4: 8   (the 7 6 may go on either 8; the 6 alone may go on the 7 of c2)
  const st = craft(puzzle, [{ values: [6, 5] }, { values: [7] }, { values: [6] }, { values: [12] }, { values: [7] }, ...KINGS(5)]);
  const seven = cardAt(st, 0, st.down[0]!);
  const six = cardAt(st, 0, st.down[0]! + 1);
  const dests = rankTargets(st, 0, st.down[0]!);
  expect(dests.length, 'the run has two columns to go to').toBeGreaterThanOrEqual(2);
  await openState(page, id, V, SEED, st);
  await tapCard(page, seven);
  await expect(page.getByTestId(`card-${six}`)).toHaveAttribute('data-pile', `t${dests[0]}`);
  await expect(moves(page)).toHaveText(String(st.moves + 1));
  await quiet(page);
  await page.waitForTimeout(260);
  // now the lower card of that run: an ordinary tap on one card
  await tapCard(page, six);
  await expect(moves(page)).toHaveText(String(st.moves + 2));
  await expect(page.getByTestId(`card-${six}`)).toHaveAttribute('data-pile', 't2');
  expect(await pileOf(page, seven), 'the 7 stays where the first tap put it').toBe(`t${dests[0]}`);
});

test('a double tap on a card plays one move: the card it uncovers is not played before it can be seen', async ({ page }) => {
  test.setTimeout(90_000);
  await timedCase('a double tap on a card', async () => {
    await freshProfile(page, 'Sy');
    await open(page);
    await dealt(page);
    // the first column whose top card has a destination and whose next card down is face down: that is the one a second tap would hit
    const m = firstMove(s0);
    const box = await settled(page.getByTestId(`card-${m.code}`));
    const at = { x: box.x + 8, y: box.y + 8 };
    const real = await tapTwice(page, at, at, 100);
    if (!gapIn(real, 100, 450)) return `the taps were ${Math.round(real)} ms apart`;
    await page.waitForTimeout(900);
    await expect(moves(page)).toHaveText('1');
    const s1 = play(puzzle.stock, s0, { kind: 'move', from: m.from, idx: m.idx, to: m.to })!;
    await quiet(page);
    await expectBoard(page, s1, puzzle.stock);
    return null;
  });
});

test('a card refused by a drag goes home at once: no leftover delay from the deal-in or from a deal', async ({ page }) => {
  test.setTimeout(60_000);
  await createProfile(page, uniqueName('Sq'));
  await open(page);
  await page.waitForTimeout(1500);
  await quiet(page);
  // "at once" is read from the delay the flight home was created with (0), not from how long a busy machine took to draw it
  const homeDelays = async (s: SpiderState, col: number): Promise<number[]> => {
    const code = s.cols[col]!.at(-1)!;
    const card = page.getByTestId(`card-${code}`);
    const home = await settled(card);
    const board = (await page.getByTestId('sp-board').boundingBox())!;
    await watchLaunches(page);
    // let go on bare felt, below every column (the zone strips are legal columns only)
    const sx = home.x + 8;
    const sy = home.y + 8;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx + 30, sy - 30, { steps: 4 });
    await page.mouse.move(board.x + board.width - 6, board.y + board.height - 6, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => {
      const r = (await card.boundingBox())!;
      return Math.abs(r.x - home.x) < 1 && Math.abs(r.y - home.y) < 1 && (await page.locator('.landing').count()) === 0;
    }).toBe(true);
    const runs = (await launches(page))[code];
    expect(runs, 'the card flew home').toBeDefined();
    return runs!;
  };
  const noDelay = (runs: number[]) => expect(Math.max(...runs), 'no leftover delay').toBe(0);
  // straight after the opening deal: the last cards dealt were the ones with the longest delay
  noDelay(await homeDelays(s0, 3));
  noDelay(await homeDelays(s0, 9));
  // straight after a deal of ten more cards: the card dealt last (column 9) and the one dealt first (column 0)
  await drawStock(page);
  await page.waitForTimeout(900);
  await quiet(page);
  const dealtState = play(puzzle.stock, s0, { kind: 'deal' })!;
  noDelay(await homeDelays(dealtState, 9));
  noDelay(await homeDelays(dealtState, 0));
});

test('reduced motion: a refused tap is outlined in red, and a finished run is on its place at once', async ({ page }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const id = await createProfile(page, uniqueName('Sr'));
  const st = craft(puzzle, [{ values: [12, 11, 10, 9, 8, 7, 6, 5] }, { values: [4, 3, 2, 1, 0] }, null, ...KINGS(6), { values: [0, 5] }]);
  await openState(page, id, V, SEED, st);
  // an ace under a six cannot be lifted: refused with a red outline, though nothing may shake
  await tapCard(page, cardAt(st, 9, st.down[9]!));
  await expect(page.locator('.hl-bad').first()).toBeVisible();
  const six = cardAt(st, 0, st.cols[0]!.length - 1);
  const king = cardAt(st, 0, st.down[0]!);
  const ace = cardAt(st, 1, st.cols[1]!.length - 1);
  await watchPile(page, ace);
  await tapCard(page, cardAt(st, 1, st.down[1]!));
  await expect(page.getByTestId(`card-${king}`)).toHaveAttribute('data-pile', 'f0');
  expect(await pileOf(page, six)).toBe('f0');
  // no stage: the ace goes from its column straight to its place, with no stop on the column it was moved to (an order, not a time)
  const { seq } = await pileSeq(page);
  expect(seq.map(([, p]) => p)).toEqual(['t1', 'f0']);
  await expect(moves(page)).toHaveText(String(st.moves + 1));
});

test('a deal that finishes a run lands first, the run flies off, and Undo brings the run and the row back', async ({ page }) => {
  test.setTimeout(90_000);
  const id = await createProfile(page, uniqueName('Se'));
  // a seed whose last row of the stock holds an ace: dealing it completes a king-to-two column
  let seed = 10100; // a random seed is five digits
  let p = spiderPuzzle(V, seed);
  const lastRow = (q: Puz) => q.stock.slice((DEALS - 1) * COLS);
  while (!lastRow(p).some((c) => c % 13 === 0)) p = spiderPuzzle(V, ++seed);
  const col = lastRow(p).findIndex((c) => c % 13 === 0);
  const spec: ({ values: number[] } | null)[] = Array.from({ length: COLS }, (_, i) => ({ values: [i + 1] }));
  spec[col] = { values: [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1] };
  const st = craft(p, spec, 1);
  const seedPuzzle = p;
  await openState(page, id, V, seed, st);
  await expectBoard(page, st, seedPuzzle.stock);
  const ace = lastRow(p)[col]!;
  const king = cardAt(st, col, st.down[col]!);
  await watchPile(page, ace);
  await drawStock(page);
  await expect(page.getByTestId(`card-${ace}`)).toHaveAttribute('data-pile', 'f0', { timeout: 12_000 });
  await quiet(page);
  const { seq } = await pileSeq(page);
  expectTwoSteps(seq, { kind: 'deal' }, 0);
  expect(seq.at(-2)![1]).toBe(`t${col}`);
  const after = play(seedPuzzle.stock, st, { kind: 'deal' })!;
  expect(after.found).toHaveLength(1);
  await expectBoard(page, after, seedPuzzle.stock);
  await expect(page.getByTestId('sp-deals')).toHaveText('0 deals left');
  expect(await pileOf(page, king)).toBe('f0');
  // Undo takes the run back to its column and the row back to the stock, in one step
  await page.getByTestId('sp-undo').click();
  await quiet(page);
  await expectBoard(page, st, seedPuzzle.stock);
  await expect(page.getByTestId('sp-deals')).toHaveText('1 deal left');
});

test('keyboard: the cursor stays visible with a run selected, starts on column 0, and Enter on an empty column does nothing at all', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Sk'));
  const st = craft(puzzle, [{ values: [8, 4, 3] }, { values: [7] }, null, ...KINGS(7)]);
  await openState(page, id, V, SEED, st);
  const cursorPile = () => page.locator('.hl-cursor').first().evaluate((e) => e.closest('[data-pile]')?.getAttribute('data-pile') ?? e.getAttribute('data-testid'));
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.hl-cursor')).toHaveCount(1);
  expect(await cursorPile(), 'the first arrow lands on column 0 whichever way it points').toBe('t0');
  await page.keyboard.press('ArrowUp'); // up to the card above the top one: the 4 (the 9 is not part of a run, but the cursor may rest on it)
  await page.keyboard.press('s');
  await expect(page.locator('.hl-src').first()).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.hl-cursor')).toHaveCount(1); // not hidden by the selection
  expect(await cursorPile()).toBe('t1');
  await page.keyboard.press('Escape');
  // an empty column: the cursor shows on its place, and Enter there plays nothing and complains about nothing
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight'); // Escape put the cursor away: columns 0, 1, 2
  await expect(page.locator('.slot.hl-cursor')).toHaveCount(1);
  const before = await moves(page).textContent();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await expect(page.locator('.hl-bad')).toHaveCount(0);
  await expect(moves(page)).toHaveText(before!);
  await expect(page.locator('.toast')).toHaveCount(0);
});

test('cards outside their column\'s movable run are dimmed, the movable ones and the face-up top are not', async ({ page }) => {
  const id = await createProfile(page, uniqueName('Sm'));
  // c0: 9 then 5 4 (the 9 is not part of the run that can move)  c1: a lone 7  c2: 8 7 6 on top of a 2 (the 2 is blocked)
  const st = craft(puzzle, [{ values: [8, 4, 3] }, { values: [6] }, { values: [1, 7, 6, 5] }, ...KINGS(7)]);
  await openState(page, id, V, SEED, st);
  const dimmed = async (col: number) => page.evaluate((c) => Array.from(document.querySelectorAll(`[data-pile="t${c}"][data-up="1"]`)).sort((a, b) => Number(a.getAttribute('data-idx')) - Number(b.getAttribute('data-idx'))).map((e) => e.classList.contains('dim')), col);
  expect(await dimmed(0)).toEqual([true, false, false]);
  expect(await dimmed(1)).toEqual([false]);
  expect(await dimmed(2)).toEqual([true, false, false, false]);
  // a dimmed card cannot be lifted: it refuses a tap and shows the default cursor
  const nine = cardAt(st, 0, st.down[0]!);
  expect(await page.getByTestId(`card-${nine}`).evaluate((e) => getComputedStyle(e).cursor)).toBe('default');
  await tapCard(page, nine);
  await expect(page.locator('.hl-bad').first()).toBeVisible();
  await expect(moves(page)).toHaveText(String(st.moves));
});

test('a slow double tap (340 ms apart) still plays only the card it was aimed at, not the one its move turned up', async ({ page }) => {
  test.setTimeout(120_000);
  // a column whose top card has a move and whose uncovered card has one too
  let spot: { code: number } | null = null;
  for (let c = 0; c < COLS && !spot; c++) {
    const idx = s0.cols[c]!.length - 1;
    const to = rankTargets(s0, c, idx)[0];
    if (to === undefined) continue;
    const next = play(puzzle.stock, s0, { kind: 'move', from: c, idx, to });
    // the card the move uncovers turns face up (not on show before: the 450 ms window) and has a move too
    if (next && next.cols[c]!.length > 0 && next.down[c]! < s0.down[c]! && rankTargets(next, c, next.cols[c]!.length - 1).length > 0) spot = { code: s0.cols[c]![idx]! };
  }
  expect(spot, 'this deal has such a spot').not.toBeNull();
  await timedCase('a slow double tap', async () => {
    await freshProfile(page, 'Sq');
    await open(page);
    await dealt(page);
    const box = await settled(page.getByTestId(`card-${spot!.code}`));
    const at = { x: box.x + 10, y: box.y + 10 };
    const real = await tapTwice(page, at, at, 340);
    if (!gapIn(real, 340, 450)) return `the taps were ${Math.round(real)} ms apart`;
    await page.waitForTimeout(700);
    await expect(moves(page)).toHaveText('1');
    return null;
  });
});

test('only the newest deal frees the deal lock: a third tap while the second row still flies deals nothing', async ({ page }) => {
  test.setTimeout(120_000);
  await timedCase('the deal lock', async () => {
    await freshProfile(page, 'Sl');
    await open(page);
    await dealt(page);
    // the taps are timed on the page's clock, from the first release, and the real times are checked afterwards
    await watchUps(page);
    const tapAt = async (ms: number) => {
      if (ms > 0) await page.evaluate((after) => new Promise<void>((done) => setTimeout(done, Math.max(0, (window as unknown as { __ups: number[] }).__ups[0]! + after - 25 - performance.now()))), ms);
      const b = (await page.getByTestId('slot-stock').boundingBox())!; // the pile that is next moves a little with every deal
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    };
    await tapAt(0);
    await tapAt(1100); // the first row has landed (about 0.7 s); its 1.5 s backstop is still pending
    await tapAt(1650); // the second row is still flying (until about 1.8 s) and the first deal's backstop has fired
    const [t1, t2, t3] = (await upTimes(page)) as [number, number, number];
    const ok = t2 - t1 >= 850 && t2 - t1 <= 1400 && t3 - t1 >= 1560 && t3 - t1 <= 1800 && t3 - t2 <= 620;
    if (!ok) return `the taps were ${Math.round(t2 - t1)} and ${Math.round(t3 - t1)} ms after the first`;
    await page.waitForTimeout(1500); // a third deal, were it to happen, happens at once: wait it out
    await expect(page.getByTestId('sp-deals')).toHaveText('3 deals left');
    await expect(moves(page)).toHaveText('2');
    return null;
  });
});

test('dealing a row keeps the dimming of each column until its dealt card has landed (no grey cards with nothing on top)', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await createProfile(page, uniqueName('Sd'));
  // ten columns that each end in a lone card: movable (not dimmed) now, and one deal is left
  const st = craft(puzzle, Array.from({ length: COLS }, (_, c) => ({ values: [3 + (c % 5)] })), 1);
  const next = play(puzzle.stock, st, { kind: 'deal' })!;
  // the card in the last column is dimmed once the deal has landed (the dealt card does not continue its run)
  const seven = st.cols[COLS - 1]!.at(-1)!;
  const col9After = next.cols[COLS - 1]!;
  expect(col9After.length).toBe(st.cols[COLS - 1]!.length + 1);
  const dimAfter = topRunLen(col9After, next.down[COLS - 1]!) === 1; // only the dealt card is movable: the card under it is dimmed
  test.skip(!dimAfter, 'the dealt card happens to continue the run in this deal');
  await openState(page, id, V, SEED, st);
  // an order, not a time: every frame from the tap until the dealt card has landed is sampled in the page, and the seven is never
  // dimmed in a frame where the card dealt onto it is still on its way
  const dealtOn = nextRow(puzzle.stock, 1)[COLS - 1]!;
  const sampling = page.evaluate(
    ([sevenId, dealtId]) =>
      new Promise<{ dimWhileFlying: number; sawFlying: boolean; dimAtEnd: boolean }>((done) => {
        const sevenEl = document.querySelector(`[data-id="${sevenId}"]`)!;
        const t0 = performance.now();
        let dimWhileFlying = 0;
        let sawFlying = false;
        let calm = 0;
        const tick = () => {
          const el = document.querySelector(`[data-id="${dealtId}"]`)!;
          const anims = el.getAnimations().filter((a) => a.playState !== 'finished');
          const flying = anims.length > 0 || (el as HTMLElement).classList.contains('moving');
          // "still on its way": not yet 80% of the way (the dimming comes with the landing, which may be a frame either side of the last 20%)
          const early = anims.length > 0 && anims.every((a) => (a.effect?.getComputedTiming().progress ?? 0) < 0.8);
          if (flying) {
            sawFlying = true;
            calm = 0;
            if (early && sevenEl.classList.contains('dim')) dimWhileFlying++;
          } else if (sawFlying) calm++;
          if (calm >= 6 || performance.now() - t0 > 8000) done({ dimWhileFlying, sawFlying, dimAtEnd: sevenEl.classList.contains('dim') });
          else requestAnimationFrame(tick);
        };
        tick();
      }),
    [seven, dealtOn] as const,
  );
  await drawStock(page);
  const r = await sampling;
  expect(r.sawFlying, 'the dealt card was seen flying').toBe(true);
  expect(r.dimWhileFlying, 'not dimmed while nothing covers it').toBe(0);
  expect(r.dimAtEnd, 'dimmed once the dealt card is on it').toBe(true);
});

test('the dead-end notice fits a 360 px phone, has a way to a new deal, and its close button can be reached', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 360, height: 640 });
  const id = await createProfile(page, uniqueName('Sw3'));
  const codes = [...puzzle.cols.flat(), ...puzzle.stock];
  const tops = codes.filter((c) => (c % 13) % 2 === 0).slice(0, COLS);
  const rest = codes.filter((c) => !tops.includes(c));
  const cols: number[][] = tops.map(() => []);
  rest.forEach((c, i) => cols[i % COLS]!.push(c));
  cols.forEach((col, i) => col.push(tops[i]!));
  const dead: SpiderState = { cols, down: cols.map((c) => c.length - 1), stock: 0, found: [], moves: 7, hints: 0, undo: [] };
  await putSpiderSave(page, id, V, SEED, dead);
  await open(page);
  const stuck = page.getByTestId('sp-stuck');
  await expect(stuck).toBeVisible({ timeout: 8000 });
  const sb = (await stuck.boundingBox())!;
  expect(sb.x).toBeGreaterThanOrEqual(0);
  expect(sb.x + sb.width).toBeLessThanOrEqual(360);
  for (const t of ['sp-stuck-undo', 'sp-stuck-restart', 'sp-stuck-new', 'sp-stuck-close']) {
    const b = (await page.getByTestId(t).boundingBox())!;
    expect(b.x, t).toBeGreaterThanOrEqual(sb.x - 0.5);
    expect(b.x + b.width, `${t} inside the notice`).toBeLessThanOrEqual(sb.x + sb.width + 0.5);
    expect(b.y + b.height, `${t} inside the notice`).toBeLessThanOrEqual(sb.y + sb.height + 0.5);
    expect(b.height, t).toBeGreaterThanOrEqual(36);
  }
  await page.getByTestId('sp-stuck-close').click();
  await expect(stuck).toHaveCount(0);
  // a new deal is one tap away from the notice itself
  await page.goto(`/play/spider?seed=${SEED}&v=${V}`);
  await expect(page.getByTestId('sp-stuck')).toBeVisible({ timeout: 8000 });
  await page.getByTestId('sp-stuck-new').click();
  await expect(page).not.toHaveURL(new RegExp(`seed=${SEED}(&|$)`));
  await expect(page.getByTestId('sp-board')).toBeVisible();
});

// well inside the 450 ms window (the card under the tap was face down): each case measures the gap it really made, retries on a
// fresh table when the machine was too slow for it, and skips with a note rather than fail on scheduling noise
for (const gap of [150, 250, 380]) {
  test(`a double tap in place (${gap} ms apart) on a card whose move turns one up plays exactly one move`, async ({ page }) => {
    test.setTimeout(120_000);
    await timedCase(`spider flip, ${gap} ms`, async () => {
      await freshProfile(page, 'Sz');
      await open(page);
      await dealt(page);
      const m = firstMove(s0); // the card under it is face down: not seen yet
      const box = await settled(page.getByTestId(`card-${m.code}`));
      const at = { x: box.x + 8, y: box.y + 8 };
      const real = await tapTwice(page, at, at, gap);
      if (!gapIn(real, gap, 450)) return `the taps were ${Math.round(real)} ms apart`;
      await page.waitForTimeout(900);
      await expect(moves(page)).toHaveText('1');
      const s1 = play(puzzle.stock, s0, { kind: 'move', from: m.from, idx: m.idx, to: m.to })!;
      await quiet(page);
      await expectBoard(page, s1, puzzle.stock);
      return null;
    });
  });
}
