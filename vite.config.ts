import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC_DIR = join(ROOT, 'public');
const SW_TEMPLATE = join(ROOT, 'src', 'pwa', 'sw.template.js');
const PRECACHE_EXT = /\.(html|js|css|webmanifest|png|svg|ico)$/;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

/**
 * Emits dist/sw.js with a precache list built from the real output: every
 * hashed JS/CSS chunk, index.html, the manifest and the icons. Only verified,
 * existing build files are listed, so the cache can never reference a missing file.
 */
function serviceWorkerPrecache(): Plugin {
  return {
    name: 'kx-service-worker-precache',
    apply: 'build',
    generateBundle(_options, bundle) {
      const entries = new Map<string, string | Uint8Array>();

      for (const [name, item] of Object.entries(bundle)) {
        entries.set(name, item.type === 'chunk' ? item.code : item.source);
      }
      for (const abs of walk(PUBLIC_DIR)) {
        const name = relative(PUBLIC_DIR, abs).split(sep).join('/');
        entries.set(name, readFileSync(abs));
      }

      // index.html is emitted after this hook, so its source is read from disk here.
      entries.set('index.html', readFileSync(join(ROOT, 'index.html')));
      const files = [...entries.keys()].filter((n) => PRECACHE_EXT.test(n)).sort();
      const hash = createHash('sha256');
      for (const f of files) hash.update(f).update(entries.get(f) ?? '');
      const version = hash.digest('hex').slice(0, 12);

      const urls = ['./', ...files.map((f) => `./${f}`)];
      // split/join replaces every occurrence (the template mentions each placeholder in a comment too).
      const source = readFileSync(SW_TEMPLATE, 'utf8')
        .split('__CACHE_VERSION__').join(version)
        .split('__PRECACHE_URLS__').join(JSON.stringify(urls));

      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
      console.info(`[KX] service worker precaching ${urls.length} app-shell files (version ${version})`);
    },
  };
}

/**
 * KING X STREET — Vite configuration.
 *
 * - `base: './'` keeps every URL relative so the build works from any sub-path
 *   (GitHub Pages, itch.io, a folder on a CDN).
 * - Dev/preview servers bind to 0.0.0.0 so the sandbox preview proxy can reach them.
 * - Three.js is split into its own chunk: large, but stable across game-code edits.
 */
export default defineConfig({
  base: './',
  plugins: [serviceWorkerPrecache()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: false,
    // Sandbox preview proxies arrive under random *.e2b.app hostnames.
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: false,
    allowedHosts: true,
  },
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three/')) return 'three';
          return undefined;
        },
      },
    },
  },
});
