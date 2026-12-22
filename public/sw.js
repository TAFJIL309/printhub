const CACHE_NAME = 'printhub-erp-v7';
const STATIC_ASSETS = [
  '/manifest.json',
  '/icons/icon.svg',
  '/images/print-hub-hero-banner.jpg',
];
const OFFLINE_CACHE_APIS = [
  '/api/products',
  '/api/services',
  '/api/customers',
  '/api/payments',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = request.url;
  if (!url.startsWith(self.location.origin)) return;
  if (url.includes('/auth/') || url.includes('/login') || url.includes('/setup')) return;

  const isCatalogApi = OFFLINE_CACHE_APIS.some((p) => url.includes(p));
  if (url.includes('/api/') && !isCatalogApi) return;

  // Network-first with cache fallback so POS, pages, and catalog keep working offline
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.status === 200) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)).catch(() => undefined);
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === 'navigate') {
          const fallback = (await caches.match('/pos')) || (await caches.match('/dashboard'));
          if (fallback) return fallback;
        }
        return new Response(JSON.stringify({ offline: true, error: 'Offline mode' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      })
  );
});
