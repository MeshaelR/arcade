import { expect, test as base } from '@playwright/test';

/**
 * ARCADE_E2E_FONT=Verdana forces that family over the app's font stack in every page of every context
 * (see playwright.config.ts). Patching Browser.newContext reaches the specs that make their own contexts too.
 */
const WIDE_FONT = process.env.ARCADE_E2E_FONT;
function forceFont(family: string) {
  const css = `:root { --font: ${family}, sans-serif !important; --font-display: ${family}, sans-serif !important; }`;
  return `(() => { const add = () => { const s = document.createElement('style'); s.setAttribute('data-e2e-font', ''); s.textContent = ${JSON.stringify(css)}; (document.head || document.documentElement).appendChild(s); };
    if (document.documentElement) add(); else new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); add(); } }).observe(document, { childList: true }); })();`;
}

/** Every test also fails on uncaught page errors and console errors (e.g. CSP violations, Svelte runtime errors). */
export const test = base.extend<object, { wideFont: void }>({
  wideFont: [
    async ({ browser }, use) => {
      if (WIDE_FONT) {
        const orig = browser.newContext.bind(browser);
        const script = forceFont(WIDE_FONT);
        browser.newContext = (async (...a: Parameters<typeof orig>) => {
          const ctx = await orig(...a);
          await ctx.addInitScript(script);
          return ctx;
        }) as typeof browser.newContext;
      }
      await use();
    },
    { scope: 'worker', auto: true },
  ],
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
