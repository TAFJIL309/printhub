const CACHE_NAME = 'printhub-erp-v12';
const STATIC_ASSETS = [
  '/manifest.json',
  '/icons/icon.svg',
  '/images/print-hub-hero-banner.jpg',
];
const WARM_PAGES = [
  '/login',
  '/pos',
  '/dashboard',
  '/invoices',
  '/flex-calculator',
  '/quotations',
  '/customers',
  '/services',
  '/products',
];
const OFFLINE_CACHE_APIS = [
  '/api/products',
  '/api/services',
  '/api/customers',
  '/api/payments',
];

function buildOfflineHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>PRINT HUB – Offline Mode</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: "Segoe UI", system-ui, sans-serif; background: #FFFEFA; color: #0F172A; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; }
    .card { max-width: 440px; width: 100%; background: #FAF6EE; border: 1px solid #E5DEC9; border-radius: 18px; overflow: hidden; text-align: center; box-shadow: 0 12px 30px rgba(15,23,42,.08); }
    .bar { display: flex; height: 5px; }
    .bar span { flex: 1; }
    .body { padding: 28px; }
    h1 { font-size: 20px; margin-bottom: 10px; }
    p { font-size: 13px; color: #475569; line-height: 1.55; margin-bottom: 20px; }
    .btns { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
    a, button { height: 40px; padding: 0 16px; border-radius: 10px; font-size: 13px; font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; border: 0; }
    .primary { background: #0E7490; color: #fff; }
    .outline { background: #fff; color: #0F172A; border: 1px solid #D6CCB2; }
  </style>
</head>
<body>
  <div class="card">
    <div class="bar"><span style="background:#06B6D4"></span><span style="background:#EC4899"></span><span style="background:#EAB308"></span><span style="background:#0F172A"></span></div>
    <div class="body">
      <h1>Internet Band Hai</h1>
      <p>Ye page abhi offline cache me saved nahi hai. Ek baar internet on karke login aur POS open kar lein — uske baad Offline Login aur Billing kaam karenge.</p>
      <div class="btns">
        <a class="primary" href="/login">Offline Login</a>
        <button class="outline" onclick="location.reload()">Retry</button>
      </div>
    </div>
  </div>
  <script>window.addEventListener('online', () => location.reload());</script>
</body>
</html>`;
}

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

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'WARM_OFFLINE_CACHE') {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const urls = [...WARM_PAGES, ...OFFLINE_CACHE_APIS];
        await Promise.allSettled(
          urls.map(async (u) => {
            try {
              const res = await fetch(u, { credentials: 'same-origin', cache: 'reload' });
              const isLoginUrl = u === '/login';
              if (res && res.status === 200 && !res.redirected && (isLoginUrl || !res.url.includes('/login'))) {
                await cache.put(u, res);
              }
            } catch {
              // ignore individual warm-up misses
            }
          })
        );
      })()
    );
  } else if (data.type === 'CLEAR_OFFLINE_CACHE') {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const keys = await cache.keys();
        await Promise.all(
          keys
            .filter((req) => {
              const p = new URL(req.url).pathname;
              // Keep /login, /pos, /flex-calculator shells so Offline Login still opens POS after Logout!
              return (WARM_PAGES.includes(p) && p !== '/login' && p !== '/pos' && p !== '/flex-calculator') || OFFLINE_CACHE_APIS.some((api) => p.startsWith(api));
            })
            .map((req) => cache.delete(req))
        );
      })()
    );
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const parsedUrl = new URL(request.url);
  if (parsedUrl.origin !== self.location.origin) return;

  const pathname = parsedUrl.pathname;
  if (pathname.startsWith('/auth/') || pathname.startsWith('/setup')) return;

  // Immutable Next.js static bundles (JS/CSS/fonts/media) -> Cache-First for instant offline loads
  if (pathname.startsWith('/_next/static/') || pathname.startsWith('/icons/') || pathname.startsWith('/images/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request)
          .then((response) => {
            if (response && response.status === 200) {
              const clone = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)).catch(() => undefined);
            }
            return response;
          })
          .catch(() => cached || new Response('', { status: 504 }));
      })
    );
    return;
  }

  // Always let /login navigate cleanly online, while serving clean cached /login shell offline
  if (pathname === '/login') {
    if (request.mode !== 'navigate') return;
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200 && !response.redirected) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/login', clone)).catch(() => undefined);
          }
          return response;
        })
        .catch(async () => {
          const cachedLogin = await caches.match('/login');
          if (cachedLogin) return cachedLogin;
          return new Response(buildOfflineHtml(), {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        })
    );
    return;
  }

  const isCatalogApi = OFFLINE_CACHE_APIS.some((p) => pathname.startsWith(p));
  if (pathname.startsWith('/api/') && !isCatalogApi) return;

  // Network-first with cache fallback so POS, pages, and catalog keep working offline
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.status === 200 && !response.redirected && !response.url.includes('/login')) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)).catch(() => undefined);
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (isCatalogApi) {
          const byPath = await caches.match(pathname);
          if (byPath) return byPath;
        }
        if (request.mode === 'navigate') {
          const fallback = (await caches.match('/login')) || (await caches.match('/pos')) || (await caches.match('/dashboard'));
          if (fallback) return fallback;
          return new Response(buildOfflineHtml(), {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }
        return new Response(JSON.stringify({ offline: true, error: 'Offline mode' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      })
  );
});
