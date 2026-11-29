const CACHE_NAME = 'nicole-beauty-parlour-v9';
const CORE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/css/styles.css',
  '/js/app.js',
  '/js/data.js',
  '/js/store.js',
  '/js/flyer.js',
  '/images/nicole-logo.jpg',
  '/images/nicole-logo-transparent.png',
  '/images/nicole-logo-light.png',
  '/images/nicole-wordmark-dark.png',
  '/images/nicole-wordmark-light.png',
  '/images/anim/logo-script.png',
  '/images/anim/logo-idot.png',
  '/images/anim/logo-crown.png',
  '/images/anim/logo-subtitle.png',
  '/images/anim/logo-tagwords.png',
  '/images/anim/logo-heart-left.png',
  '/images/anim/logo-heart-right.png',
  '/images/price-menu-card.jpg',
  '/icons/icon-192.png',
  '/icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        // F6: cache each asset individually so a single missing file does not
        // fail the whole install.
        await Promise.allSettled(CORE_ASSETS.map((url) => cache.add(url)));
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/')) return;

  // Network-first for HTML/CSS/JS so updates appear immediately; cache-first with background refresh for images
  const isImage = url.pathname.startsWith('/images/') || url.pathname.startsWith('/icons/');
  if (isImage) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const net = fetch(request)
          .then((res) => {
            if (res && res.status === 200) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(request, copy));
            }
            return res;
          })
          .catch(() => cached);
        return cached || net;
      })
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(request, copy));
        }
        return res;
      })
      .catch(() => caches.match(request))
  );
});
