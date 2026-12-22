const CACHE_PREFIX = 'publinet-timer-';
const CACHE_NAME = `${CACHE_PREFIX}v1`;
const APP_URL = new URL('./', self.location);
const APP_PATH = APP_URL.pathname;
const INDEX_URL = new URL('index.html', APP_URL).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const response = await fetch(INDEX_URL, { cache: 'reload' });
    if (!response.ok) throw new Error(`Impossible de mettre en cache l’application (${response.status}).`);

    const html = await response.clone().text();
    const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)]
      .map(([, path]) => new URL(path, APP_URL).href);
    await cache.put(INDEX_URL, response);
    await cache.addAll([
      APP_URL.href,
      new URL('manifest.webmanifest', APP_URL).href,
      new URL('icons/icon-192.png', APP_URL).href,
      new URL('icons/icon-512.png', APP_URL).href,
      new URL('icons/icon.svg', APP_URL).href,
      ...assets
    ]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(APP_PATH)) {
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    if (request.mode === 'navigate') {
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(INDEX_URL, response.clone());
        return response;
      } catch {
        return (await cache.match(request)) || (await cache.match(INDEX_URL));
      }
    }

    const cached = await cache.match(request);
    if (cached) return cached;

    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  })());
});
