// sw.js — LifeOS service worker

const CACHE_NAME = 'lifeos-cache-v2'; // On change la version pour forcer la mise à jour

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './css/pro.css',
  './js/chart_theme.js',
  './js/auth.js',
  './js/supabase.js',
  './js/app.js',
  './js/overview.js',
  './js/life.js',
  './js/goals.js',
  './js/trading.js',
  './js/dca.js',
  './js/dca_chart.js',
  './js/inventories.js',
  './js/tasks.js',
  './js/portfolio_chart.js',
  './js/networth.js',
  './js/acurast.js',
  './js/candidatures.js',
  './js/ai-assistant.js',
  './js/monthly_report.js',
  './icons/icon-192.png',
  './js/theme.js',
  './js/weather.js',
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

  // Ne jamais intercepter Supabase, Gemini, etc.
  if (req.url.includes('supabase.co') || req.url.includes('googleapis.com')) return;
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