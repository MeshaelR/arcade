import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The svelte plugin only compiles the runes modules (*.svelte.ts) that the sync tests import; no component is rendered.
  plugins: [svelte()],
  test: {
    include: ['games/**/*.test.ts', 'web/src/**/*.test.ts'],
    environment: 'node',
    // every suite runs in parallel on one box; the generators (mystery, spider, klondike) are slow under load
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
