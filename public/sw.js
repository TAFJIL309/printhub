const CACHE_NAME = 'printhub-erp-v6';
const STATIC_ASSETS = [
  '/manifest.json',
  '/icons/icon.svg',
  '/images/print-hub-hero-banner.jpg',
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
  const url = request.url;
  if (
    request.method !== 'GET' ||
    url.includes('/api/') ||
    url.includes('/auth/') ||
    url.includes('/login') ||
    url.includes('/setup') ||
    request.mode === 'navigate'
  ) {
    return;
  }
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.status === 200 && url.startsWith(self.location.origin)) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)).catch(() => undefined);
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
