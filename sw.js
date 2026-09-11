// sw.js — LifeOS service worker
// Stratégie: "network-first" pour tout ce qui est mis en cache — l'app est
// en développement actif, donc on privilégie toujours la version la plus
// récente quand la connexion est là, et on ne retombe sur le cache que
// hors-ligne. Les appels Supabase ne sont JAMAIS interceptés: on ne veut
// ni servir de données périmées, ni risquer de bloquer une écriture.

const CACHE_NAME = 'lifeos-cache-v1';

const APP_SHELL = [
  './',
  './index.html',
  './css/style.css',
  './js/app.js',
  './js/auth.js',
  './js/supabase.js',
  './js/overview.js',
  './js/life.js',
  './js/trading.js',
  './js/dca.js',
  './js/dca_chart.js',
  './js/inventories.js',
  './js/tasks.js',
  './js/notion_sync.js',
  './js/portfolio_chart.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .catch(err => console.warn('SW install: some assets failed to cache', err))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  const req = event.request;

  // Ne jamais intercepter Supabase (données live + auth) — toujours réseau direct.
  if (req.url.includes('supabase.co')) return;

  // Ne jamais intercepter les requêtes non-GET (POST/PATCH/etc.)
  if (req.method !== 'GET') return;

  event.respondWith(
    fetch(req)
      .then(res => {
        const resClone = res.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(req, resClone));
        return res;
      })
      .catch(() => caches.match(req))
  );
});
