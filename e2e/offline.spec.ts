import { expect, test } from './fixtures';
import { createProfile, finishStub, today, uniqueName } from './helpers';

test('offline: shell and a stub game open; a result queued offline reaches the board after reconnect', async ({ page, context, request }) => {
  const name = uniqueName('Off');
  const id = await createProfile(page, name);

  // Wait until the service worker has precached everything (shell + every game chunk).
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const names = await caches.keys();
        let n = 0;
        for (const c of names) n += (await (await caches.open(c)).keys()).length;
        return n;
      }),
    )
    .toBeGreaterThan(25);
  await page.reload(); // now controlled by the service worker
  await expect(page.getByTestId('tiles')).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('tiles')).toBeVisible();
  await expect(page.getByTestId('avatar')).toHaveText(name.slice(0, 1).toUpperCase());

  // a deep link works offline too (navigation fallback), including the lazy game chunk
  await page.goto('/play/demo');
  await expect(page.getByTestId('stub-seed')).toBeVisible();
  await finishStub(page);
  await page.getByTestId('done-home').click();
  await expect(page.getByTestId('status-demo')).toContainText('✓');

  // not on the server yet
  const before = await request.get(`/api/board?date=${today()}`);
  const row = ((await before.json()) as { players: { id: string; games: Record<string, { daily: unknown }> }[] }).players.find((p) => p.id === id)!;
  expect(row.games.demo!.daily).toBeNull();

  await context.setOffline(false);
  await expect
    .poll(async () => {
      const r = await request.get(`/api/board?date=${today()}`);
      const p = ((await r.json()) as { players: { id: string; games: Record<string, { daily: { solved: boolean } | null }> }[] }).players.find((x) => x.id === id)!;
      return p.games.demo!.daily?.solved ?? false;
    }, { timeout: 15_000 })
    .toBe(true);
  await expect(page.getByTestId(`board-${name}-demo`)).toContainText('✓');
});

test('the manifest does not lock the orientation (landscape card play must work on an installed Android app)', async ({ request }) => {
  const m = (await (await request.get('/manifest.webmanifest')).json()) as { orientation?: string };
  expect(m.orientation).toBe('any');
});
