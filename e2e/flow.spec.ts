import { expect, test } from './fixtures';
import { dailySeed } from '../games/core/daily.ts';
import { createProfile, finishStub, newDevice, outboxCount, pickProfile, saveOnServer, today, uniqueName } from './helpers';

// The shell is exercised through `demo`, a permanent hidden fixture game (games/demo). Real games are
// built by other people and replace their own stubs without touching these specs.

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
  // Settings is reachable from Home (an installed app has no address bar)
  await page.getByTestId('settings-link').click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page.getByTestId('palette-cb')).toBeVisible();
  await page.goBack();
  // the same name typed again returns the same profile (case-insensitive), no duplicate
  const list = await page.request.get('/api/players');
  const names = ((await list.json()) as { name: string }[]).map((p) => p.name);
  expect(names.filter((n) => n === a)).toHaveLength(1);
});

test('one tap from Home to a daily; finishing it lands on the board once; replay is read-only and adds nothing', async ({ page, request }) => {
  const name = uniqueName('Dee');
  const id = await createProfile(page, name);

  await expect(page.getByTestId('status-demo')).toHaveText('Not started');
  await page.getByTestId('play-demo').click();
  await expect(page).toHaveURL(/\/play\/demo$/);
  await expect(page.getByTestId('shell-subtitle')).toContainText('Daily');
  await expect(page.getByTestId('stub-seed')).toBeVisible();
  await page.getByTestId('stub-tap').click();
  await finishStub(page);
  await expect(page.getByTestId('done-time')).toBeVisible();

  const board = async () => {
    const r = await request.get(`/api/board?date=${today()}`);
    const j = (await r.json()) as { players: { id: string; games: Record<string, { daily: { timeMs: number; solved: boolean } | null; streak: number }> }[] };
    return j.players.find((p) => p.id === id)!.games.demo!;
  };
  await expect.poll(async () => (await board()).daily?.solved ?? false).toBe(true);
  const first = (await board()).daily!.timeMs;
  expect((await board()).streak).toBe(1);
  expect(await outboxCount(page, id)).toBe(0);

  await page.getByTestId('done-home').click();
  await expect(page.getByTestId('status-demo')).toContainText('✓');
  await expect(page.getByTestId('streak-demo')).toContainText('1');
  await expect(page.getByTestId(`board-${name}-demo`)).toContainText('✓');

  // Replay: reopens solved, read-only, same result, no second result.
  await page.getByTestId('play-demo').click();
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
  await page.goto('/play/demo?seed=48213&v=b');
  await expect(page.getByTestId('seed-chip')).toHaveText('#48213');
  await expect(page.getByTestId('stub-seed')).toHaveText('48213');
  // the level button opens the slider at this puzzle's level; Play starts a new puzzle at the level chosen
  await expect(page.getByTestId('level-chip')).toContainText('Variant B');
  await page.getByTestId('level-chip').click();
  await expect(page.getByTestId('challenge-level')).toHaveText('Variant B');
  await page.getByTestId('challenge-slider').fill('0');
  await expect(page.getByTestId('challenge-level')).toHaveText('Variant A');
  await page.getByTestId('challenge-play').click();
  await expect(page).toHaveURL(/\/play\/demo\?seed=\d{5}&v=a/);
  await expect(page.getByTestId('level-chip')).toContainText('Variant A');
  await page.getByTestId('shell-info').click();
  await page.getByTestId('new-random').click();
  await expect(page).toHaveURL(/\/play\/demo\?seed=\d{5}&v=a/);
  await expect(page.getByTestId('seed-chip')).not.toHaveText('#48213');
  await page.getByTestId('shell-home').click();
  await page.getByTestId('random-demo').click();
  await expect(page.getByTestId('challenge-level')).toHaveText('Variant A'); // remembered
  await page.getByTestId('challenge-play').click();
  await expect(page).toHaveURL(/\/play\/demo\?seed=\d{5}&v=a/);
  // unfinished random puzzles show up under Continue
  await page.getByTestId('stub-tap').click();
  await page.getByTestId('shell-home').click();
  await expect(page.getByTestId('continue-row')).toContainText('Demo');
});

test('a finished puzzle is read-only; unknown game and unknown route are handled', async ({ page }) => {
  await createProfile(page, uniqueName('Ned'));
  await page.goto('/play/nonsense');
  await expect(page.getByText('There is nothing at this address.')).toBeVisible();
  await page.goto('/definitely/not/a/page');
  await expect(page.getByText('There is nothing at this address.')).toBeVisible();
  await page.goto('/play/demo');
  await finishStub(page);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('stub-finish')).toHaveCount(0);
});

test('saves follow the profile to a fresh browser (reinstall / second device)', async ({ page, browser }) => {
  const name = uniqueName('Kay');
  const id = await createProfile(page, name);
  await page.goto('/play/demo?seed=48213&v=b');
  await page.getByTestId('stub-tap').click();
  await page.getByTestId('stub-tap').click();
  await expect(page.getByText('taps 2')).toBeVisible();
  // wait for the debounced push to reach the server
  await expect
    .poll(async () => {
      const r = await page.request.get(`/api/progress?player=${id}`);
      return ((await r.json()) as { key: string }[]).map((x) => x.key);
    })
    .toContain('demo:random:b:48213');

  const fresh = await newDevice(browser);
  const p2 = await fresh.newPage();
  await pickProfile(p2, name);
  await expect(p2.getByTestId('continue-row')).toContainText('Demo');
  await p2.goto('/play/demo?seed=48213&v=b');
  await expect(p2.getByText('taps 2')).toBeVisible();
  await fresh.close();
});

test('two devices get the same daily seed', async ({ browser }) => {
  const seeds: string[] = [];
  for (let i = 0; i < 2; i++) {
    const ctx = await newDevice(browser);
    const page = await ctx.newPage();
    await createProfile(page, uniqueName(`Dev${i}`));
    await page.getByTestId('play-demo').click();
    seeds.push((await page.getByTestId('stub-seed').textContent()) ?? '');
    await ctx.close();
  }
  expect(seeds[0]).toBe(seeds[1]);
  expect(seeds[0]).toBe(String(dailySeed('demo', today())));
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
  await page.goto('/play/demo?seed=22222&v=a');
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

// ---- sync correctness across devices (these were real bugs) ----

test('a second device cannot replay a finished daily: it opens solved and read-only', async ({ page, browser }) => {
  const name = uniqueName('Zed');
  const id = await createProfile(page, name); // device A
  const ctxB = await newDevice(browser);
  const b = await ctxB.newPage();
  await pickProfile(b, name); // device B sits on Home, synced before A plays
  await expect(b.getByTestId('status-demo')).toHaveText('Not started');

  await page.getByTestId('play-demo').click();
  await finishStub(page);
  await expect.poll(async () => (await saveOnServer(page, id, `demo:daily:${today()}`))?.done).toBe(true);

  await b.getByTestId('play-demo').click(); // B never refreshed: opening the puzzle asks the server first
  await expect(b.getByTestId('done-sheet')).toBeVisible();
  await expect(b.getByTestId('stub-finish')).toHaveCount(0);
  await expect(b.getByTestId('stub-done')).toBeVisible();
  const row = await saveOnServer(page, id, `demo:daily:${today()}`);
  expect(row?.done).toBe(true);
  await ctxB.close();
});

test('opening a puzzle on a second device restores what the server holds (bookmark / reinstall)', async ({ page, browser }) => {
  const name = uniqueName('Yan');
  const id = await createProfile(page, name);
  await page.goto('/play/demo');
  for (let i = 0; i < 3; i++) await page.getByTestId('stub-tap').click();
  await expect.poll(async () => ((await saveOnServer(page, id, `demo:daily:${today()}`))?.state as { taps: number } | undefined)?.taps).toBe(3);
  const ctxB = await newDevice(browser);
  const b = await ctxB.newPage();
  await b.goto('/');
  await b.evaluate(([pid, n]) => localStorage.setItem('arcade.profile', JSON.stringify({ id: pid, name: n })), [id, name]);
  await b.goto('/play/demo'); // straight into the puzzle, no Home first
  await expect(b.getByText('taps 3')).toBeVisible();
  await ctxB.close();
});

test('looking at a stale copy and leaving never rolls back newer progress', async ({ page, browser }) => {
  const name = uniqueName('Xia');
  const id = await createProfile(page, name); // A
  const key = 'demo:random:b:48213';
  const taps = async () => ((await saveOnServer(page, id, key))?.state as { taps: number } | undefined)?.taps;
  await page.goto('/play/demo?seed=48213&v=b');
  await page.getByTestId('stub-tap').click();
  await expect.poll(taps).toBe(1);

  const ctxB = await newDevice(browser);
  const b = await ctxB.newPage();
  await pickProfile(b, name);
  await b.goto('/play/demo?seed=48213&v=b');
  await expect(b.getByText('taps 1')).toBeVisible();

  for (let i = 0; i < 3; i++) await page.getByTestId('stub-tap').click(); // A moves on to 4
  await expect.poll(taps).toBe(4);

  await b.getByTestId('shell-home').click(); // B leaves without a move
  await b.waitForTimeout(2800); // longer than the push debounce
  expect(await taps()).toBe(4);
  await ctxB.close();
});

test('a saved state the game cannot read does not lock the puzzle', async ({ page }) => {
  const id = await createProfile(page, uniqueName('Wes'));
  const r = await page.request.put(`/api/progress/${encodeURIComponent(`demo:daily:${today()}`)}`, {
    data: {
      player: id,
      updatedAt: new Date().toISOString(),
      payload: { state: null, elapsedMs: 10, done: false, genVersion: 2, variant: 'a', seed: dailySeed('demo', today()) },
    },
  });
  expect(r.status()).toBe(200);
  await page.reload();
  await page.getByTestId('play-demo').click();
  await expect(page.getByTestId('stub-finish')).toBeVisible(); // started over instead of "Could not open this puzzle"
  await page.reload();
  await expect(page.getByTestId('stub-finish')).toBeVisible();
});

test('a server that lost the database learns the profile again and receives the device\'s results', async ({ page }) => {
  const name = uniqueName('Vic');
  const id = `z${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`.replace(/[^a-z0-9]/g, '').slice(0, 10).padEnd(10, 'q');
  await page.goto('/');
  await page.evaluate(([pid, n]) => localStorage.setItem('arcade.profile', JSON.stringify({ id: pid, name: n })), [id, name]);
  await page.reload(); // the server has never heard of this profile
  await expect(page.getByTestId('tiles')).toBeVisible();
  await page.getByTestId('play-demo').click();
  await finishStub(page);
  await expect
    .poll(async () => {
      const r = await page.request.get(`/api/board?date=${today()}`);
      const j = (await r.json()) as { players: { id: string; games: Record<string, { daily: { solved: boolean } | null }> }[] };
      return j.players.find((p) => p.id === id)?.games.demo?.daily?.solved ?? false;
    }, { timeout: 15_000 })
    .toBe(true);
  expect(await outboxCount(page, id)).toBe(0);
});

test('Home moves to the new day after midnight while the app stays open', async ({ page }) => {
  await page.clock.install({ time: new Date() });
  await createProfile(page, uniqueName('Mid'));
  await page.getByTestId('play-demo').click();
  await finishStub(page);
  await page.getByTestId('done-home').click();
  await expect(page.getByTestId('status-demo')).toContainText('✓');
  await page.clock.fastForward('26:00:00');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByTestId('status-demo')).toHaveText('Not started');
});

test('Back from Home does not walk back into puzzles', async ({ page }) => {
  await createProfile(page, uniqueName('Bak'));
  await page.getByTestId('play-demo').click();
  await expect(page.getByTestId('game-shell')).toBeVisible();
  await page.getByTestId('shell-home').click();
  await expect(page.getByTestId('tiles')).toBeVisible();
  await page.goBack();
  expect(page.url()).not.toContain('/play/');
});
