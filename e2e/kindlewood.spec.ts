import { expect, test } from './fixtures';
import { createProfile, newDevice, pickProfile, saveOnServer, uniqueName } from './helpers';

test('reconnecting a phone clears a selection from a superseded deal', async ({ page, browser }) => {
  const name = uniqueName('Sync');
  const id = await createProfile(page, name);
  const phone = await newDevice(browser);
  try {
    const other = await phone.newPage();
    await pickProfile(other, name);
    await page.getByTestId('play-kindlewood').tap();
    await other.getByTestId('play-kindlewood').tap();
    await expect(other.locator('.rack .kw-card')).toHaveCount(8);
    await phone.setOffline(true);
    await other.locator('.rack button').first().tap();
    await expect(other.locator('.formula')).toBeVisible();
    for (let i = 0; i < 5; i++) await page.locator('.rack button').nth(i).tap();
    await page.locator('footer .play').tap();
    await expect
      .poll(async () => (await saveOnServer(page, id, 'kindlewood:sandbox'))?.state)
      .toMatchObject({ warmth: 150 });
    await phone.setOffline(false);
    await expect(other.locator('.warm strong')).toHaveText('150');
    await expect(other.locator('.formula')).toHaveCount(0);
    await expect(other.locator('footer .play')).toBeDisabled();
    await other.locator('.rack button').first().tap();
    await expect(other.locator('.rack .chosen')).toHaveCount(1);
    await other.locator('footer .play').tap();
    await expect(other.locator('.stats strong').first()).toHaveText('2');
  } finally {
    await phone.close();
  }
});

test('a phone without an audio device can still play and save a hand', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'AudioContext', {
      value: class {
        constructor() {
          throw new DOMException('Audio device unavailable', 'NotSupportedError');
        }
      },
    });
    HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('Muted by browser', 'NotAllowedError'));
  });
  await createProfile(page, uniqueName('Quiet'));
  await page.getByTestId('play-kindlewood').tap();
  const cards = page.locator('.rack .kw-card');
  for (let i = 0; i < 5; i++) await cards.nth(i).tap();
  await page.locator('footer .play').tap();
  await expect(page.locator('.warm strong')).toHaveText('150');
  await expect(page.locator('.kw-burst')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.warm strong')).toHaveText('150');
});

test('the deck and guide fit narrow phones and can be closed after scrolling', async ({ page }) => {
  await createProfile(page, uniqueName('Pocket'));
  await page.getByTestId('play-kindlewood').tap();
  const dialog = page.locator('.kw dialog');
  for (const [width, height] of [
    [320, 568],
    [568, 320],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const button of ['.deck', '.guide']) {
      await page.locator('.kw footer ' + button).tap();
      await expect(dialog).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      await dialog.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      const close = dialog.getByRole('button', { name: 'Close' });
      await expect(close).toBeInViewport({ ratio: 0.99 });
      await close.tap();
      await expect(dialog).not.toBeVisible();
    }
  }
});

test('card order persists without changing the deal or the selected cards', async ({ page }) => {
  await createProfile(page, uniqueName('Sort'));
  await page.getByTestId('play-kindlewood').tap();
  const ranks = page.locator('.rack .rank');
  await expect(ranks).toHaveCount(8);
  const dealt = await ranks.allTextContents();
  const toggle = async () => {
    await page.getByRole('button', { name: 'Options' }).tap();
    await page.getByRole('button', { name: /Card order/ }).tap();
  };
  await page.locator('.rack button').first().tap();
  await toggle();
  await expect(page.locator('.chosen .rank')).toHaveText(dealt[0]!);
  await page.reload();
  await expect(ranks).toHaveText([...dealt].sort((a, b) => Number(a) - Number(b)));
  await toggle();
  await expect(ranks).toHaveText(dealt);
});

test('Kindlewood opens from Arcade, saves the deal and keeps a chosen charm', async ({ page }) => {
  await createProfile(page, uniqueName('Camp'));
  await page.getByTestId('play-kindlewood').tap();
  const cards = page.locator('.rack .kw-card');
  await expect(cards).toHaveCount(8);
  for (const [width, height] of [
    [320, 568],
    [360, 640],
    [568, 320],
    [812, 290],
    [844, 390],
    [412, 730],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    if (width === 812) {
      await page.locator('.kw').evaluate((el) => el.setAttribute('style', '--sal:44px;--sar:44px;--sab:21px'));
    }
    if (width === 412) {
      await page.locator('.kw').evaluate((el) => el.setAttribute('style', '--sat:47px;--sab:34px'));
    }
    for (const el of [...(await cards.all()), ...(await page.locator('.kw footer button').all())]) {
      await expect(el).toBeInViewport({ ratio: 0.98 });
      const box = (await el.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    const last = (await cards.last().boundingBox())!;
    expect(last.y + last.height).toBeLessThan((await page.locator('footer .play').boundingBox())!.y);
    await cards.nth(3).tap();
    await cards.nth(3).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const formula = (await page.locator('.formula').boundingBox())!;
    const chosen = (await cards.nth(3).boundingBox())!;
    expect(formula.y + formula.height).toBeLessThan(chosen.y);
    await cards.nth(3).tap();
    await page.locator('.kw').evaluate((el) => el.removeAttribute('style'));
  }
  for (let turn = 0; turn < 4; turn++) {
    for (let i = 0; i < 5; i++) await cards.nth(i).tap();
    if (!turn) {
      await cards.nth(5).tap();
      await expect(page.locator('.rack .chosen')).toHaveCount(5);
      await expect(page.locator('.limit')).toHaveText('5 cards max');
      await expect(page.locator('.formula')).toContainText('150');
    }
    await page.locator('footer .play').tap();
    await expect(page.locator('.kw-burst')).toHaveCount(0);
    if (!turn) {
      await page.reload();
      await expect(page.locator('.warm strong')).toHaveText('150');
    }
    if (await page.locator('dialog').isVisible()) break;
  }
  await expect(page.locator('dialog .charm')).toHaveCount(3);
  await page.locator('dialog .charm').first().tap();
  await expect(page.locator('.night')).toContainText('Night 2');
  await cards.first().tap();
  await page.locator('footer .discard').tap();
  await expect(page.locator('.stats strong').last()).toHaveText('2');
  await page.locator('nav a').tap();
  await expect(page.getByTestId('status-kindlewood')).toHaveText('Night 2/8');
  await page.getByTestId('play-kindlewood').tap();
  await expect(page.locator('.trinkets span')).toHaveCount(1);
  await expect(page.locator('.stats strong').last()).toHaveText('2');
});

test('Blaze preview, reroll and spark spending survive phone reloads', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await createProfile(page, uniqueName('Blaze'));
  await page.getByTestId('play-kindlewood').tap();
  const cards = page.locator('.rack .kw-card');
  const blaze = page.locator('.kindle');
  await blaze.tap();
  await expect(page.locator('dialog')).toContainText('300 warmth');
  await page.locator('.close').tap();
  for (const i of [5, 7]) await cards.nth(i).tap();
  await expect(page.locator('.pending')).toHaveCount(3);
  await page.locator('footer .play').tap();
  await expect(page.locator('.kw-burst')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.lit')).toHaveCount(3);
  for (let i = 0; i < 5; i++) await cards.nth(i).tap();
  await blaze.tap();
  await expect(page.locator('.formula strong')).toHaveText('+300');
  await blaze.tap();
  await expect(page.locator('.formula strong')).toHaveText('+150');
  await blaze.tap();
  await page.locator('footer .play').tap();
  await expect(page.locator('.earn')).toContainText('4 sparks');
  const before = await page.locator('.charm b').allTextContents();
  await page.locator('.shop button').last().tap();
  await expect(page.locator('.earn')).toContainText('2 sparks');
  const after = await page.locator('.charm b').allTextContents();
  expect(after.every((c) => !before.includes(c))).toBe(true);
  await page.reload();
  await expect(page.locator('.charm b')).toHaveText(after);
  await expect(page.locator('.shop button').first()).toBeDisabled();
  await page.locator('.shop button').last().tap();
  await expect(page.locator('.earn')).toContainText('0 sparks');
  await expect(page.locator('.shop button').last()).toBeDisabled();
});

test('the music loads as audio, plays after a tap, and stops when sound is off', async ({ page }) => {
  const blocked: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) blocked.push(m.text());
  });
  const track = await page.request.get('/kindlewood/dusk.mp3');
  expect(track.headers()['content-type']).toBe('audio/mpeg');
  expect((await page.request.get('/kindlewood/clearing.webp')).headers()['content-type']).toBe('image/webp');
  await createProfile(page, uniqueName('Music'));
  await page.getByTestId('play-kindlewood').tap();
  await expect.poll(() => page.locator('audio').evaluate((a: HTMLAudioElement) => a.src)).toMatch(/^blob:/);
  await page.locator('.rack button').first().tap();
  await expect.poll(() => page.locator('audio').evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Options' }).tap();
  await page.locator('.kw dialog').getByRole('button', { name: /sound/i }).tap();
  await expect.poll(() => page.locator('audio').evaluate((a: HTMLAudioElement) => a.paused)).toBe(true);
  expect(blocked).toEqual([]);
});
