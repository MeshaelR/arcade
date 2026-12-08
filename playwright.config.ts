import { defineConfig } from '@playwright/test';

// Port from the environment so several checkouts can run in parallel (PORT=4301 npm run test:e2e).
const PORT = Number(process.env.PORT ?? 4300);
const mobile = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', ...mobile },
  projects: [
    { name: 'mobile-390', testIgnore: /viewport\.spec|landscape\.spec/, use: { browserName: 'chromium', viewport: { width: 390, height: 844 } } },
    { name: 'mobile-360', testMatch: /viewport\.spec/, use: { browserName: 'chromium', viewport: { width: 360, height: 640 } } },
    // a phone turned on its side: only landscape.spec.ts (the shell asks for the phone to be turned back)
    { name: 'landscape-844', testMatch: /landscape\.spec/, use: { browserName: 'chromium', viewport: { width: 844, height: 390 } } },
    { name: 'mobile-430', testMatch: /viewport\.spec/, use: { browserName: 'chromium', viewport: { width: 430, height: 932 } } },
  ],
  // The REAL server serving the built dist with a throw-away database (see e2e/server.ts).
  webServer: {
    command: 'bun e2e/server.ts',
    url: `http://localhost:${PORT}/healthz`,
    env: { PORT: String(PORT), ARCADE_DIST: 'dist' },
    reuseExistingServer: false,
    timeout: 30_000,
    stdout: 'pipe',
  },
});
