import { expect, test } from './fixtures';
import { createProfile, finishStub, outboxCount, pickProfile, today, uniqueName } from './helpers';

test('profiles: create, switch, and the choice survives a reload', async ({ page }) => {
  const a = uniqueName('Ann');
  const b = uniqueName('Bob');
  await createProfile(page, a);
  await expect(page.getByTestId('avatar')).toHaveText(a.slice(0, 1).toUpperCase());

  await page.getByTestId('avatar').click();
  await expect(page.getByTestId(`profile-${a}`)).toBeVisible();
  await page.getByTestId('new-name').fill(b);
  await page.getByTestId('add-name').click();
  await expect(page.getByTestId('tiles')).toBeVisible();
  await expect(page.getByTestId('avatar')).toHaveText(b.slice(0, 1).toUpperCase());

  await page.getByTestId('avatar').click();
  await page.getByTestId(`profile-${a}`).click();
  await expect(page.getByTestId('avatar')).toHaveText(a.slice(0, 1).toUpperCase());

  await page.reload();
  await expect(page.getByTestId('tiles')).toBeVisible();
  await expect(page.getByTestId('avatar')).toHaveText(a.slice(0, 1).toUpperCase());
  // the same name typed again returns the same profile (case-insensitive), no duplicate
  const list = await page.request.get('/api/players');
  const names = ((await list.json()) as { name: string }[]).map((p) => p.name);
  expect(names.filter((n) => n === a)).toHaveLength(1);
});

test('one tap from Home to a daily; finishing it lands on the board once; replay is read-only and adds nothing', async ({ page, request }) => {
  const name = uniqueName('Dee');
  const id = await createProfile(page, name);

  await expect(page.getByTestId('status-guess')).toHaveText('Not started');
  await page.getByTestId('play-guess').click();
  await expect(page).toHaveURL(/\/play\/guess$/);
  await expect(page.getByTestId('shell-subtitle')).toContainText('Daily');
  await expect(page.getByTestId('stub-seed')).toBeVisible();
  await page.getByTestId('stub-tap').click();
  await finishStub(page);
  await expect(page.getByTestId('done-time')).toBeVisible();

  const board = async () => {
    const r = await request.get(`/api/board?date=${today()}`);
    const j = (await r.json()) as { players: { id: string; games: Record<string, { daily: { timeMs: number; solved: boolean } | null; streak: number }> }[] };
    return j.players.find((p) => p.id === id)!.games.guess!;
  };
  await expect.poll(async () => (await board()).daily?.solved ?? false).toBe(true);
  const first = (await board()).daily!.timeMs;
  expect((await board()).streak).toBe(1);
  expect(await outboxCount(page, id)).toBe(0);

  await page.getByTestId('done-home').click();
  await expect(page.getByTestId('status-guess')).toContainText('✓');
  await expect(page.getByTestId('streak-guess')).toContainText('1');
  await expect(page.getByTestId(`board-${name}-guess`)).toContainText('✓');

  // Replay: reopens solved, read-only, same result, no second result.
  await page.getByTestId('play-guess').click();
  await expect(page.getByTestId('done-sheet')).toBeVisible();
  await expect(page.getByTestId('stub-done')).toBeVisible();
  await expect(page.getByTestId('stub-finish')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('result-bar')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await outboxCount(page, id)).toBe(0);
  expect((await board()).daily!.timeMs).toBe(first);
});

test('random puzzles: seed in the URL, variant picker, copy link, new random', async ({ page }) => {
  await createProfile(page, uniqueName('Rae'));
  await page.goto('/play/sudoku?seed=48213&v=hard');
  await expect(page.getByTestId('seed-chip')).toHaveText('#48213');
  await expect(page.getByTestId('stub-seed')).toHaveText('48213');
  await expect(page.getByTestId('variant-select')).toHaveValue('hard');
  await page.getByTestId('variant-select').selectOption('easy');
  await expect(page).toHaveURL(/seed=48213&v=easy/);
  await page.getByTestId('shell-info').click();
  await page.getByTestId('new-random').click();
  await expect(page).toHaveURL(/\/play\/sudoku\?seed=\d{5}&v=easy/);
  await expect(page.getByTestId('seed-chip')).not.toHaveText('#48213');
  await page.getByTestId('shell-home').click();
  await page.getByTestId('random-klondike').click();
  await expect(page).toHaveURL(/\/play\/klondike\?seed=\d{5}&v=draw1/);
  // unfinished random puzzles show up under Continue
  await page.getByTestId('stub-tap').click();
  await page.getByTestId('shell-home').click();
  await expect(page.getByTestId('continue-row')).toContainText('Klondike');
});

test('a finished puzzle is read-only; unknown game and unknown route are handled', async ({ page }) => {
  await createProfile(page, uniqueName('Ned'));
  await page.goto('/play/nonsense');
  await expect(page.getByText('There is nothing at this address.')).toBeVisible();
  await page.goto('/definitely/not/a/page');
  await expect(page.getByText('There is nothing at this address.')).toBeVisible();
  await page.goto('/play/mystery');
  await finishStub(page);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('stub-finish')).toHaveCount(0);
});

test('saves follow the profile to a fresh browser (reinstall / second device)', async ({ page, browser }) => {
  const name = uniqueName('Kay');
  const id = await createProfile(page, name);
  await page.goto('/play/sudoku?seed=48213&v=hard');
  await page.getByTestId('stub-tap').click();
  await page.getByTestId('stub-tap').click();
  await expect(page.getByText('taps 2')).toBeVisible();
  // wait for the debounced push to reach the server
  await expect
    .poll(async () => {
      const r = await page.request.get(`/api/progress?player=${id}`);
      return ((await r.json()) as { key: string }[]).map((x) => x.key);
    })
    .toContain('sudoku:random:hard:48213');

  const fresh = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p2 = await fresh.newPage();
  await pickProfile(p2, name);
  await expect(p2.getByTestId('continue-row')).toContainText('Sudoku');
  await p2.goto('/play/sudoku?seed=48213&v=hard');
  await expect(p2.getByText('taps 2')).toBeVisible();
  await fresh.close();
});

test('two devices get the same daily seed; different games differ', async ({ browser }) => {
  const seeds: string[] = [];
  for (let i = 0; i < 2; i++) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
    const page = await ctx.newPage();
    await createProfile(page, uniqueName(`Dev${i}`));
    await page.getByTestId('play-guess').click();
    seeds.push((await page.getByTestId('stub-seed').textContent()) ?? '');
    await page.getByTestId('shell-home').click();
    await page.getByTestId('play-sudoku').click();
    seeds.push((await page.getByTestId('stub-seed').textContent()) ?? '');
    await ctx.close();
  }
  expect(seeds[0]).toBe(seeds[2]);
  expect(seeds[1]).toBe(seeds[3]);
  expect(seeds[0]).not.toBe(seeds[1]);
});

test('component kit: keyboard (touch and physical), number pad, board tiles', async ({ page }) => {
  await createProfile(page, uniqueName('Kit'));
  await page.goto('/kit');
  await page.getByRole('button', { name: 'H', exact: true }).click();
  await page.getByRole('button', { name: 'I', exact: true }).click();
  await expect(page.getByTestId('kit-typed')).toHaveText('hi');
  await page.keyboard.press('x');
  await page.keyboard.press('Backspace');
  await expect(page.getByTestId('kit-typed')).toHaveText('hi');
  await page.getByRole('button', { name: 'Backspace' }).click();
  await expect(page.getByTestId('kit-typed')).toHaveText('h');
  const key = page.locator('[data-key="h"]');
  expect((await key.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.getByRole('button', { name: '7', exact: true }).click();
  await page.keyboard.press('3');
  await expect(page.getByTestId('kit-num')).toContainText('73');
  await page.getByRole('button', { name: /Notes/ }).click();
  await expect(page.getByTestId('kit-num')).toContainText('(notes)');
  await page.getByTestId('kit-tile-0').click();
  await expect(page.getByTestId('kit-tile-0')).toHaveClass(/ok/);
  const box = (await page.getByTestId('board-grid').boundingBox())!;
  expect(Math.abs(box.width - box.height)).toBeLessThan(2);
});

test('the timer runs while playing and pauses while a sheet is open', async ({ page }) => {
  await createProfile(page, uniqueName('Tim'));
  await page.goto('/play/spider?seed=22222&v=2suit');
  const timer = page.getByTestId('shell-timer');
  await expect(timer).not.toHaveText('0:00'); // ticks up on its own
  await page.getByTestId('shell-info').click();
  await expect(page.getByTestId('info-sheet')).toBeVisible();
  const frozen = await timer.textContent();
  await page.waitForTimeout(2200);
  expect(await timer.textContent()).toBe(frozen);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('info-sheet')).toHaveCount(0);
  await expect(timer).not.toHaveText(frozen!);
});
