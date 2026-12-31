import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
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

/**
 * Ships the licence notices with the app: LICENSE.txt, NOTICE.txt (the CC BY-SA attribution for the word lists) and
 * THIRD-PARTY-LICENSES.txt, which carries the copyright notice and licence text of every npm package that ended up in
 * the production bundle (MIT asks for the notice in copies) plus Hono, which `bun build` bundles into the server.
 * They land in dist/, so the server serves them (/NOTICE.txt ...) and the service worker precaches them.
 */
// Not visible to the bundler: Hono is bundled into server.js by `bun build`; the registration helper is injected by the
// PWA plugin as a virtual module; the Workbox runtime pieces are written into sw.js and workbox-*.js after the bundle.
const ALSO_SHIPPED = ['hono', 'vite-plugin-pwa', 'workbox-core', 'workbox-precaching', 'workbox-routing'];
const NL = String.fromCharCode(10);
function licenceFiles(): Plugin {
  const repo = join(root, '..');
  const pkgDirOf = (id: string): string | null => {
    const p = id.split('?')[0]!.split(String.fromCharCode(92)).join('/');
    const at = p.lastIndexOf('/node_modules/');
    if (at < 0) return null;
    const parts = p.slice(at + '/node_modules/'.length).split('/');
    const name = parts[0]!.startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]!;
    return p.slice(0, at) + '/node_modules/' + name;
  };
  return {
    name: 'arcade-licence-files',
    apply: 'build',
    generateBundle(_options, bundle) {
      const dirs = new Set<string>();
      for (const item of Object.values(bundle)) {
        if (item.type !== 'chunk') continue;
        for (const id of item.moduleIds ?? Object.keys(item.modules ?? {})) {
          const d = pkgDirOf(id);
          if (d) dirs.add(d);
        }
      }
      for (const name of ALSO_SHIPPED) dirs.add(join(repo, 'node_modules', name).split(String.fromCharCode(92)).join('/'));
      const entries: string[] = [];
      for (const dir of [...dirs].sort()) {
        const pj = join(dir, 'package.json');
        if (!existsSync(pj)) continue;
        const pkg = JSON.parse(readFileSync(pj, 'utf8')) as { name: string; version: string; license?: string; repository?: string | { url?: string } };
        const repoUrl = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
        const texts = readdirSync(dir)
          .filter((f) => /^(licen[sc]e|copying)/i.test(f))
          .map((f) => readFileSync(join(dir, f), 'utf8').trim());
        const body = texts.join(NL + NL) || `Licensed under ${pkg.license ?? 'its own terms'}; the package ships no separate licence file.`;
        entries.push([`${pkg.name} ${pkg.version} (${pkg.license ?? 'see package'})`, repoUrl ?? '', '', body].filter((l, i) => i !== 1 || l).join(NL));
      }
      const head = `Third-party software in this app and its server, with each package's copyright notice and licence.${NL}Generated at build time from the production bundle.${NL}`;
      const emit = (fileName: string, source: string) => this.emitFile({ type: 'asset', fileName, source });
      const rule = NL + NL + '='.repeat(78) + NL + NL;
      emit('THIRD-PARTY-LICENSES.txt', head + NL + entries.join(rule) + NL);
      for (const [file, out] of [['LICENSE', 'LICENSE.txt'], ['NOTICE', 'NOTICE.txt']] as const) {
        const src = join(repo, file);
        if (existsSync(src)) emit(out, readFileSync(src, 'utf8'));
      }
    },
  };
}

export default defineConfig({
  root,
  plugins: [
    svelte(),
    licenceFiles(),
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
        orientation: 'any',
        theme_color: '#fdf3e9',
        background_color: '#fdf3e9',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Precache the shell AND every game chunk (they are all emitted into dist/assets).
        globPatterns: ['**/*.{js,css,html,svg,png,json,webmanifest,txt,woff2}', 'kindlewood/*.{webp,mp3}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/healthz/, /\.txt$/],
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
