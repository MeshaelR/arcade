import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['games/**/*.test.ts', 'web/src/**/*.test.ts'],
    environment: 'node',
  },
});
