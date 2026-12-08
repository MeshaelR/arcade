import { expect, test as base } from '@playwright/test';

/** Every test also fails on uncaught page errors and console errors (e.g. CSP violations, Svelte runtime errors). */
export const test = base.extend({
  page: async ({ page }, use) => {
    // Home hides the fixture game from people; the suite switches it on.
    await page.context().addInitScript(() => {
      try {
        localStorage.setItem('arcade.demo', '1');
      } catch {
        /* about:blank has no storage */
      }
    });
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const t = m.text();
      if (/Failed to load resource|ERR_INTERNET_DISCONNECTED|net::ERR_/.test(t)) return; // expected while offline
      problems.push(`console.error: ${t}`);
    });
    await use(page);
    expect(problems).toEqual([]);
  },
});
export { expect };
