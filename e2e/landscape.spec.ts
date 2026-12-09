import { expect, test } from './fixtures';
import { createProfile, uniqueName } from './helpers';

// A phone turned on its side (iOS ignores the manifest's orientation lock, and so does a browser tab): the boards would
// shrink to a dot matrix. The shell asks for the phone to be turned back instead. Runs in the 844x390 project only.
// Card tables (meta.layout 'table': Klondike, and Spider once it is ported) play on their side: see cards-landscape.spec.ts.
const GAMES = ['guess', 'wordsearch', 'alchemy', 'crossword', 'sudoku', 'mystery', 'spider'];

test('landscape phone: every phone-layout game asks for the phone to be turned upright, and plays on once it is', async ({ page }) => {
  await createProfile(page, uniqueName('Lnd'));
  // Home still works sideways: it scrolls
  await expect(page.getByTestId('tiles')).toBeVisible();
  const sw = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, w: window.innerWidth }));
  expect(sw.s).toBeLessThanOrEqual(sw.w);

  for (const g of GAMES) {
    await page.goto(`/play/${g}`);
    await expect(page.getByTestId('turn-upright')).toBeVisible();
    // the game itself is out of sight, not squeezed into a sliver
    const visibleKids = await page.$$eval('[data-testid="game-shell"] .stage > *', (els) => els.filter((e) => (e as HTMLElement).offsetParent !== null && !e.classList.contains('turn')).length);
    expect(visibleKids, g).toBe(0);
    // the header (Home, info) stays reachable
    await expect(page.getByTestId('shell-home')).toBeVisible();
  }

  // turned upright: the notice goes and the game is there, and the clock only ran in between
  await page.goto('/play/sudoku');
  await expect(page.getByTestId('turn-upright')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('turn-upright')).toHaveCount(0);
  await expect(page.getByTestId('game-shell').locator('.stage > *').first()).toBeVisible();
  await expect(page.getByTestId('shell-timer')).toHaveText('0:00');
});
