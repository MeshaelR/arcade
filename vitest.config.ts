import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['games/**/*.test.ts', 'web/src/**/*.test.ts'],
    environment: 'node',
    // every suite runs in parallel on one box; the generators (mystery, spider, klondike) are slow under load
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
