// Service Worker - مخزن الخردة
// الشبكة أولاً للصفحة (حتى تظهر التحديثات فوراً) مع الرجوع للكاش عند انقطاع الإنترنت.
// طلبات Google Apps Script لا تُخزن أبداً.
const CACHE_NAME = 'scrap-v10';
const PRECACHE = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png', './favicon.png',
  './app.css', './config.js', './engine.js', './firebase.js', './vendor/firebase/firebase-app-compat.js', './vendor/firebase/firebase-auth-compat.js', './vendor/firebase/firebase-firestore-compat.js', './Code.gs', './vendor/alpine.min.js', './vendor/html2pdf/html2pdf.bundle.min.js', './vendor/cairo/cairo.css', './vendor/fontawesome/css/all.min.css',
  './vendor/fontawesome/webfonts/fa-solid-900.woff2', './vendor/fontawesome/webfonts/fa-brands-400.woff2',
  './vendor/cairo/cairo-arabic-400-normal.woff2', './vendor/cairo/cairo-arabic-700-normal.woff2', './vendor/cairo/cairo-arabic-900-normal.woff2',
  './js/backup.js', './js/companies.js', './js/core.js', './js/data.js', './js/forms.js', './js/loader.js', './js/print.js', './js/reports.js', './js/sorting.js', './js/partners.js', './js/sw-register.js', './css/style.css', './screens/cash.html', './screens/exp.html', './screens/home.html', './screens/moves.html', './screens/parties.html', './screens/reports.html', './screens/settings.html', './screens/start.html', './screens/stock.html', './modals/admin.html', './modals/cash.html', './modals/company.html', './modals/invoice.html', './modals/items.html', './modals/parties.html', './modals/periods.html', './modals/prices.html', './modals/workers.html', './modals/sorting.html', './modals/partners.html'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.includes('script.google.com') || url.hostname.includes('googleusercontent.com')) return;

  event.respondWith(
    fetch(req)
      .then(res => {
        if (res && (res.ok || res.type === 'opaque')) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then(r => r || caches.match('./index.html')))
  );
});
