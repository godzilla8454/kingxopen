/**
 * Registers the service worker in production builds only. In dev, a cached shell
 * would hide code changes, so it is intentionally skipped.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => console.info('[KX] service worker active for scope', reg.scope))
      .catch((err: unknown) => console.warn('[KX] service worker registration failed', err));
  });
}
