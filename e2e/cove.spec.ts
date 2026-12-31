import { expect, test } from './fixtures';
import { createProfile, saveOnServer, uniqueName } from './helpers';

// A headless browser draws the 3D park on the processor, slowly on a busy or small machine: one pixel per point is a third of the work.
test.use({ deviceScaleFactor: 1 });

test('Coaster Cove opens from Arcade, builds a custom ride and restores it for the profile', async ({ page }) => {
  test.setTimeout(240_000);
  const id = await createProfile(page, uniqueName('Cove'));
  const button = (name: string) => page.getByRole('button', { name, exact: true }).last();
  await page.getByTestId('play-cove').tap();
  await expect(page.getByTestId('cove')).toBeVisible();
  // Tap the wheel hub on the map itself. The same touch must not dismiss its panel.
  await page.locator('.cove canvas').tap({ position: { x: 292, y: 355 } });
  await expect(page.locator('.sheet h2')).toHaveText('Sky wheel');
  await button('Close').tap();
  await button('Ride cam').tap();
  await expect(page.locator('.onboard b')).toHaveText(/[1-9]\d* km\/h/);
  await button('Exit ride').tap();
  await button('Coaster').tap();
  await button('Custom').tap();
  for (const pair of ['1, 4', '0, 3', '0, 1', '1, 0', '5, 0', '6, 1', '6, 3', '5, 4'])
    await button('Add point ' + pair).tap();
  await button('Point 4').tap();
  await page.getByLabel('Height in metres').fill('19');
  await page.getByLabel('Coaster name').fill('Starship');
  await button('Blue').tap();
  await page.getByRole('checkbox', { name: /barrel roll/ }).check();
  await page.getByText('Place coaster', { exact: false }).tap();
  await button('Build').tap();
  await expect
    .poll(async () => (await saveOnServer(page, id, 'cove:sandbox'))?.state)
    .toMatchObject({
      built: 1,
      lots: expect.arrayContaining([
        expect.objectContaining({
          name: 'Starship',
          color: 1,
          roll: true,
          track: expect.arrayContaining([[0, 1, 19]]),
        }),
      ]),
    });
  await page.getByTestId('shell-home').tap();
  await expect(page.getByTestId('status-cove')).toContainText('guests');
  await page.getByTestId('play-cove').tap();
  await button('Park').tap();
  await page.getByText('Attractions', { exact: false }).tap();
  await page.getByText('Starship', { exact: false }).tap();
  await button('Ride cam').tap();
  await expect(page.locator('.onboard')).toContainText('Starship');
  await button('Ride sound').tap();
  await expect(button('Ride sound')).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 844, height: 390 });
  await button('Exit ride').tap();
  await button('Rides').tap();
  await page.getByText('Freefall', { exact: false }).tap();
  await button('Build').tap();
  await expect(page.locator('.placing')).toHaveCount(0);
});
