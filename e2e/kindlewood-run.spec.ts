import { test, expect } from './fixtures';
import { createProfile, uniqueName } from './helpers';
import { start, play, choose, gild, offers, phase } from '../games/kindlewood';
import { move, pickCharm } from '../games/kindlewood/testStrategy';

test('a full offline run, stacked charms, victory, and another run', async ({ page, context }) => {
  test.setTimeout(150_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await createProfile(page, uniqueName('Ember'));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  await page.getByTestId('play-kindlewood').tap();
  await expect(page.locator('.kw-card')).toHaveCount(8);
  const cards = page.locator('.rack .kw-card');
  let state = start(0);
  for (let turn = 0; turn < 80 && phase(state) !== 'won'; turn++) {
    if (phase(state) === 'choose') {
      await expect(page.locator('.charm')).toHaveCount(3);
      while (state.sparks >= 3) {
        const index = state.gilded.lastIndexOf(Math.min(...state.gilded));
        await page.locator('.shop button').first().tap();
        await page.locator('.forge button').nth(index).tap();
        state = gild(state, index);
        await expect(page.locator('.earn')).toContainText(state.sparks + ' sparks');
      }
      const id = pickCharm(state);
      await page.locator('.charm').nth(offers(state).indexOf(id)).tap();
      state = choose(state, id);
      await expect(page.locator('.trinkets span')).toHaveCount(state.night - 1);
      const tray = page.locator('.trinkets');
      expect((await tray.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      if (state.night === 8) {
        await page.setViewportSize({ width: 412, height: 730 });
        await page.locator('.kw').evaluate((el) => el.setAttribute('style', '--sat:47px;--sab:34px'));
        const hud = (await page.locator('.hud').boundingBox())!;
        const charms = (await tray.boundingBox())!;
        expect(charms.y - hud.y - hud.height).toBeGreaterThanOrEqual(10);
        expect(charms.y + charms.height).toBeLessThan((await page.locator('.rack').boundingBox())!.y);
      }
      if (state.night === 5) {
        await page.reload();
        await expect(page.locator('.night')).toContainText('Night 5');
        await page.locator('.trinkets').tap();
        await expect(page.locator('.charm')).toHaveCount(4);
        await page.locator('.close').tap();
      }
      continue;
    }
    expect(phase(state)).toBe('play');
    const { picks, discard, ignite, points } = move(state);
    if (ignite) await page.locator('.kindle').tap();
    for (const pick of picks) await cards.nth(state.hand.indexOf(pick)).tap();
    if (!discard) await expect(page.locator('.formula strong')).toHaveText('+' + points);
    await page.locator(discard ? 'footer .discard' : 'footer .play').tap();
    state = play(state, picks, discard, ignite);
    await expect(page.locator('.kw-burst')).toHaveCount(0);
    await expect(page.locator('.warm strong')).toHaveText(String(state.warmth));
  }
  await expect(page.locator('dialog h2')).toHaveText('Eight nights aglow!');
  await page.getByRole('button', { name: 'New run' }).tap();
  await expect(page.locator('.night')).toContainText('Night 1');
  await expect(page.locator('.trinkets')).toHaveCount(0);
  await context.setOffline(false);
});
