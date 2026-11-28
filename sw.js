/* ==========================================================================
   AETHER HUB // Lightweight PWA Service Worker
   Caches static shell for instant mobile launch; never intercepts /api/sync.
   ========================================================================== */

const CACHE_NAME = 'aether-hub-shell-v3';
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/assets/icon.svg',
  '/css/styles.css',
  '/js/almanac.js',
  '/js/world.js',
  '/js/news.js',
  '/js/food.js',
  '/js/storage.js',
  '/js/sync.js',
  '/js/audio.js',
  '/js/markdown.js',
  '/js/app.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never cache cloud sync API or external live feeds
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) {
    return;
  }

  // Network-first with cache fallback so updates arrive immediately while staying offline-safe
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('/index.html')))
  );
});
