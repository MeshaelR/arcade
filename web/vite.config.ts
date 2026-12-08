import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const root = fileURLToPath(new URL('.', import.meta.url));
const api = `http://localhost:${process.env.PORT ?? 8080}`;
// Chunks that hold a game's modules (games/<id>/** or web/src/games/<id>/**) are named game-<id>-<hash>.js,
// so scripts/check-budgets.mjs can prove every game is a lazy chunk outside the initial route.
const GAME_DIR = /\/games\/(?!core\/)([a-z0-9]+)\//;
function gameOf(moduleIds: string[]): string | undefined {
  for (const raw of moduleIds) {
    const id = raw.split(String.fromCharCode(92)).join('/');
    if (id.includes('node_modules')) continue;
    const m = GAME_DIR.exec(id);
    if (m) return m[1];
  }
  return undefined;
}

export default defineConfig({
  root,
  plugins: [
    svelte(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: '/',
        name: 'Arcade',
        short_name: 'Arcade',
        description: 'Daily and random puzzles for the household.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#163c3a',
        background_color: '#163c3a',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Precache the shell AND every game chunk (they are all emitted into dist/assets).
        globPatterns: ['**/*.{js,css,html,svg,png,json,webmanifest}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/healthz/],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: false,
        maximumFileSizeToCacheInBytes: 1_500_000,
      },
    }),
  ],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    rolldownOptions: {
      output: {
        chunkFileNames: (chunk: { moduleIds: string[] }) => {
          const g = gameOf(chunk.moduleIds);
          return g ? `assets/game-${g}-[hash].js` : 'assets/[name]-[hash].js';
        },
      },
    },
  },
  server: {
    host: true,
    proxy: { '/api': api, '/healthz': api },
  },
});
