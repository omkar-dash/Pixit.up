/* =========================================================
   PixelForge – sw.js  (Service Worker)
   Offline-first caching strategy
   ========================================================= */

const CACHE_NAME  = 'pixelforge-v1.2';
const STATIC_URLS = [
  './',
  './index.html',
  './app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  'https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&family=JetBrains+Mono:wght@300;400;500&display=swap',
];

// ── Install: pre-cache static shell ──────────────────────────
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      // Cache what we can, ignore failures for external resources
      return Promise.allSettled(
        STATIC_URLS.map(url => cache.add(url).catch(() => {}))
      );
    }).then(() => self.skipWaiting())
  );
});

// ── Activate: clear old caches ────────────────────────────────
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

// ── Fetch: cache-first for static, network-first for API ──────
self.addEventListener('fetch', event => {
  const req = event.request;

  // Skip non-GET and cross-origin except fonts
  if (req.method !== 'GET') return;

  // Cache-first strategy for app shell
  if (req.destination === 'document' ||
      req.destination === 'script'   ||
      req.destination === 'style'    ||
      req.destination === 'image'    ||
      req.destination === 'font'     ||
      req.url.includes('fonts.goog')) {

    event.respondWith(
      caches.match(req).then(cached => {
        if (cached) return cached;
        return fetch(req).then(res => {
          // Only cache successful responses
          if (res && res.status === 200 && res.type !== 'opaque') {
            const clone = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, clone));
          }
          return res;
        }).catch(() => {
          // Offline fallback for documents
          if (req.destination === 'document') {
            return caches.match('./index.html');
          }
        });
      })
    );
    return;
  }

  // Default: network with cache fallback
  event.respondWith(
    fetch(req).catch(() => caches.match(req))
  );
});

// ── Background Sync (future use) ──────────────────────────────
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
