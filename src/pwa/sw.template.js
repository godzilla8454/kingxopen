/*
 * KING X STREET — service worker (app shell only).
 *
 * Placeholders below are replaced by vite.config.ts at build time:
 *   __CACHE_VERSION__  → content hash of the build output
 *   __PRECACHE_URLS__  → JSON array of every built app-shell file
 *
 * Strategy:
 *   - Navigations: network first, fall back to cached index.html (offline launch).
 *   - Precached files: cache first.
 *   - Everything else (future GLB models, audio, API): network only, not cached here.
 *     Large 3D assets get their own verified cache in a later part.
 */
const CACHE_VERSION = '__CACHE_VERSION__';
const CACHE_PREFIX = 'kingx-street-shell-';
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;
const PRECACHE_URLS = __PRECACHE_URLS__;

const scopeUrl = (path) => new URL(path, self.registration.scope).href;
const PRECACHED = new Set(PRECACHE_URLS.map((p) => new URL(p, self.location).href));
const INDEX_URL = scopeUrl('./index.html');

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      // addAll is all-or-nothing: a missing file aborts install, keeping the old cache.
      await cache.addAll([...PRECACHED]);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

async function networkFirstNavigation(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(INDEX_URL, response.clone());
    return response;
  } catch {
    const cached = await cache.match(INDEX_URL);
    return cached || Response.error();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request.url);
  if (cached) return cached;
  return fetch(request);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }
  if (PRECACHED.has(url.href)) {
    event.respondWith(cacheFirst(request));
  }
});
