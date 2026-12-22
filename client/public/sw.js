
const CACHE_NAME = 'meowstik-v1';
const STATIC_ASSETS = [
  '/',
  '/favicon.png',
  '/manifest.json'
];
// Expire cached responses after 3 minutes; get approval before increasing this TTL.
const CACHE_TTL_MS = 3 * 60 * 1000;
const CACHED_AT_HEADER = 'X-Meowstik-Cached-At';

async function pruneExpiredEntries(cache) {
  const requests = await cache.keys();
  await Promise.all(requests.map(async (request) => {
    const response = await cache.match(request);
    if (!response) return;
    const cachedAt = Number(response.headers.get(CACHED_AT_HEADER));
    if (!Number.isFinite(cachedAt) || Date.now() - cachedAt >= CACHE_TTL_MS) {
      await cache.delete(request);
    }
  }));
}

function withCacheTimestamp(response) {
  const headers = new Headers(response.headers);
  headers.set(CACHED_AT_HEADER, String(Date.now()));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(STATIC_ASSETS);
      const requests = await cache.keys();
      await Promise.all(requests.map(async (request) => {
        const response = await cache.match(request);
        await cache.put(request, withCacheTimestamp(response));
      }));
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (new URL(event.request.url).pathname === '/api/experiments/csrf-token') return;
  
  event.respondWith(
    (async () => {
      let cache;
      try {
        cache = await caches.open(CACHE_NAME);
        await pruneExpiredEntries(cache);
      } catch {}
      try {
        const response = await fetch(event.request);
        if (response.status === 200 && cache) {
          const responseClone = response.clone();
          await cache.put(event.request, withCacheTimestamp(responseClone)).catch(() => {});
        }
        return response;
      } catch {
        return (await cache?.match(event.request).catch(() => null)) || Response.error();
      }
    })()
  );
});



