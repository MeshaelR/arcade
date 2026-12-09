import { expect, test } from './fixtures';
import { dailySeed } from '../games/core/daily.ts';
import demo from '../games/demo/index';
import { createProfile, today, uniqueName } from './helpers';
import type { Page } from '@playwright/test';

// Saves of an older genVersion (finding 19, shell half), driven through the demo fixture: genVersion 2, and a migrate()
// from 1 that adds 1000 to the taps. A v1 save with taps -1 makes migrate return null, with -2 it throws.

const KEY = () => `demo:daily:${today()}`;
const seed = () => dailySeed('demo', today());

async function putV1(page: Page, id: string, state: unknown, extra: Record<string, unknown> = {}, genVersion = 1) {
  const r = await page.request.put(`/api/progress/${encodeURIComponent(KEY())}`, {
    data: { player: id, updatedAt: new Date().toISOString(), payload: { state, elapsedMs: 7000, done: false, genVersion, variant: 'a', seed: seed(), ...extra } },
  });
  expect(r.status()).toBe(200);
}
const onServer = async (page: Page, id: string) => {
  const rows = (await (await page.request.get(`/api/progress?player=${id}`)).json()) as { key: string; payload: { genVersion: number; state: { taps: number; finished: boolean }; done: boolean; elapsedMs: number; solved?: boolean } }[];
  return rows.find((r) => r.key === KEY())?.payload;
};
const toasts = (page: Page) => page.locator('.toast');

test('the demo fixture is at genVersion 2 and can migrate', () => {
  expect(demo.genVersion).toBe(2);
  expect(demo.migrate!(null as never, { taps: 4, finished: false }, 1)).toEqual({ taps: 1004, finished: false });
  expect(demo.migrate!(null as never, { taps: -1 }, 1)).toBeNull();
  expect(() => demo.migrate!(null as never, { taps: -2 }, 1)).toThrow();
});

test('an old save is migrated on open: progress and clock kept, no toast, and nothing written until the first move', async ({ page }) => {
  const id = await createProfile(page, uniqueName('Mg'));
  await putV1(page, id, { finished: false, taps: 5 });
  await page.goto('/play/demo');
  await expect(page.getByText('taps 1005')).toBeVisible();
  await expect(page.getByTestId('shell-timer')).toHaveText(/^0:0[7-9]|0:1\d/); // elapsedMs 7000 kept
  await expect(toasts(page)).toHaveCount(0);
  // glancing alone writes nothing: the row on the server is still genVersion 1
  await page.waitForTimeout(2800);
  expect((await onServer(page, id))!.genVersion).toBe(1);
  // the first move writes the migrated state under the current genVersion
  await page.getByTestId('stub-tap').click();
  await expect.poll(async () => (await onServer(page, id))?.genVersion, { timeout: 10_000 }).toBe(2);
  expect((await onServer(page, id))!.state.taps).toBe(1006);
  // a reload reads the new row as it is: no second migration
  await page.reload();
  await expect(page.getByText('taps 1006')).toBeVisible();
});

test('a finished old save opens finished, is written back at once, and keeps its tile and time', async ({ page }) => {
  const id = await createProfile(page, uniqueName('Mf'));
  await putV1(page, id, { finished: true, taps: 9 }, { done: true, solved: true, elapsedMs: 83_000 });
  await page.goto('/');
  await expect(page.getByTestId('status-demo')).toHaveText('✓ 1:23');
  await page.goto('/play/demo');
  await expect(page.getByTestId('stub-done')).toBeVisible();
  await expect(page.getByTestId('result-bar')).toContainText('Solved');
  await expect(page.getByTestId('result-bar')).toContainText('1:23');
  await expect.poll(async () => (await onServer(page, id))?.genVersion, { timeout: 10_000 }).toBe(2);
  const row = (await onServer(page, id))!;
  expect(row).toMatchObject({ done: true, solved: true, elapsedMs: 83_000 });
  expect(row.state.taps).toBe(1009);
  await page.getByTestId('done-home').click();
  await expect(page.getByTestId('status-demo')).toHaveText('✓ 1:23');
});

for (const [name, state] of [
  ['migrate returns null', { finished: false, taps: -1 }],
  ['migrate throws', { finished: false, taps: -2 }],
] as const) {
  test(`an old save that cannot be migrated (${name}) starts over with one toast, and Home does not count it`, async ({ page }) => {
    const id = await createProfile(page, uniqueName('Mx'));
    await putV1(page, id, state);
    await page.goto('/');
    await expect(page.getByTestId('status-demo')).toHaveText('Not started');
    await expect(page.getByTestId('continue-row')).toHaveCount(0);
    await page.getByTestId('play-demo').click();
    await expect(page.getByText('taps 0')).toBeVisible();
    await expect(toasts(page)).toHaveText('This puzzle changed in an update, so it starts over');
    // opening it again, even after a reload, does not repeat the message
    await page.reload();
    await expect(page.getByText('taps 0')).toBeVisible();
    await page.waitForTimeout(600);
    await expect(toasts(page)).toHaveCount(0);
  });
}

test('a finished save that cannot be migrated is not shown as finished on Home', async ({ page }) => {
  const id = await createProfile(page, uniqueName('Mu'));
  await putV1(page, id, { finished: true, taps: -1 }, { done: true, solved: true });
  await page.goto('/');
  await expect(page.getByTestId('status-demo')).toHaveText('Not started');
});

test('a save from a newer build is not read either, and says so', async ({ page }) => {
  const id = await createProfile(page, uniqueName('Mn'));
  await putV1(page, id, { finished: false, taps: 3 }, {}, 3);
  await page.goto('/');
  await expect(page.getByTestId('status-demo')).toHaveText('Not started');
  await page.getByTestId('play-demo').click();
  await expect(page.getByText('taps 0')).toBeVisible();
  await expect(toasts(page)).toContainText('newer version');
});

test('progress made on another device under the old build is adopted, migrated, while the puzzle sits open and untouched', async ({ page }) => {
  const id = await createProfile(page, uniqueName('Ma'));
  await page.goto('/play/demo');
  await expect(page.getByText('taps 0')).toBeVisible();
  await putV1(page, id, { finished: false, taps: 4 });
  // a sync brings the row in; the open, untouched puzzle takes it
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('taps 1004')).toBeVisible({ timeout: 10_000 });
  // and a move after that carries on from the migrated state
  await page.getByTestId('stub-tap').click();
  await expect(page.getByText('taps 1005')).toBeVisible();
});
