import { expect, test } from './fixtures';
import { createProfile, uniqueName } from './helpers';

test('a bad seed in a puzzle link says so; it never opens today\'s daily', async ({ page }) => {
  await createProfile(page, uniqueName('Lnk'));
  for (const q of ['?seed=777&v=hard', '?seed=abc', '?seed=123456']) {
    await page.goto(`/play/sudoku${q}`);
    await expect(page.getByTestId('bad-link')).toContainText('not valid');
    await expect(page.getByTestId('game-shell')).toHaveCount(0);
    expect(new URL(page.url()).search).toBe(q); // the address is left alone
  }
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByTestId('tiles')).toBeVisible();
});

test('an unknown variant is corrected in the address bar, and the page shows the variant it names', async ({ page }) => {
  await createProfile(page, uniqueName('Var'));
  await page.goto('/play/sudoku?seed=48213&v=nope');
  await expect(page.getByTestId('seed-chip')).toHaveText('#48213');
  await expect(page).toHaveURL(/\/play\/sudoku\?seed=48213&v=medium$/);
  await page.goto('/play/sudoku?v=hard'); // a variant without a seed is the daily, and the address says so
  await expect(page.getByTestId('shell-subtitle')).toContainText('Daily');
  await expect(page).toHaveURL(/\/play\/sudoku$/);
});

test('rename and remove a name from Who is playing; a phone still holding a removed name is sent back to the picker', async ({ page, browser, request }) => {
  const keep = uniqueName('Kp');
  const typo = uniqueName('Ty');
  const renamed = uniqueName('Rn');
  await createProfile(page, keep);
  // a second name is created through the picker
  await page.getByTestId('avatar').click();
  await page.getByTestId('new-name').fill(typo);
  await page.getByTestId('add-name').click();
  await expect(page.getByTestId('tiles')).toBeVisible();

  // another phone is signed in as `typo`
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p2 = await phone.newPage();
  await p2.goto('/');
  await p2.getByTestId(`profile-${typo}`).click();
  await expect(p2.getByTestId('tiles')).toBeVisible();

  // rename it from the first phone
  await page.getByTestId('avatar').click();
  await page.getByTestId(`manage-${typo}`).click();
  await page.getByTestId('rename-to').fill(renamed);
  await page.getByTestId('rename-save').click();
  await expect(page.getByTestId(`profile-${renamed}`)).toBeVisible();
  await expect(page.getByTestId(`profile-${typo}`)).toHaveCount(0);
  // and the name taken by someone else is refused
  await page.getByTestId(`manage-${renamed}`).click();
  await page.getByTestId('rename-to').fill(keep);
  await page.getByTestId('rename-save').click();
  await expect(page.getByTestId('manage-sheet')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('manage-sheet')).toHaveCount(0);

  // remove it, behind a confirmation that says what is lost
  await page.getByTestId(`manage-${renamed}`).click();
  await page.getByTestId('remove-start').click();
  await expect(page.getByTestId('remove-warning')).toContainText('cannot be brought back');
  await page.getByTestId('remove-confirm').click();
  await expect(page.getByTestId(`profile-${renamed}`)).toHaveCount(0);
  const names = ((await (await request.get('/api/players')).json()) as { name: string }[]).map((p) => p.name);
  expect(names).toContain(keep);
  expect(names).not.toContain(renamed);

  // the other phone, still signed in as the removed name, is told and sent to the picker; it does not bring the name back
  await p2.reload();
  await expect(p2.getByRole('heading', { name: "Who's playing?" })).toBeVisible({ timeout: 15_000 });
  const after = ((await (await request.get('/api/players')).json()) as { name: string }[]).map((p) => p.name);
  expect(after).not.toContain(renamed);
  await phone.close();
});

test('toasts sit under the header, never over the controls at the bottom', async ({ page }) => {
  await createProfile(page, uniqueName('Tst'));
  await page.getByTestId('settings-link').click();
  await page.getByRole('button', { name: 'Sync now' }).click();
  const toast = page.locator('.toast').first();
  await expect(toast).toBeVisible();
  const b = (await toast.boundingBox())!;
  const vh = page.viewportSize()!.height;
  expect(b.y).toBeLessThan(120);
  expect(b.y + b.height).toBeLessThan(vh / 3);
});
