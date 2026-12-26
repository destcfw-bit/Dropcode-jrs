'use strict';
const SHELL_CACHE = 'dropcode-admin-shell-v3';
const SHELL = ['/admin/', '/admin/app.js', '/admin/editor.js', '/admin/style.css'];
const PUBLIC_ICONS = ['/assets/admin-icon-192.png', '/assets/icon-512.png', '/assets/icon-180.png'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL_CACHE).then(cache => cache.addAll(SHELL)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('dropcode-admin-shell-') && key !== SHELL_CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  // Never intercept authentication, account data, receipts or write requests.
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  const navigation = event.request.mode === 'navigate' && (url.pathname === '/admin' || url.pathname.startsWith('/admin/'));
  const allowed = SHELL.includes(url.pathname) || PUBLIC_ICONS.includes(url.pathname);
  if (!navigation && !allowed) return;
  event.respondWith((async () => {
    const key = navigation ? '/admin/' : url.pathname;
    try {
      const response = await fetch(event.request);
      if (response.ok) {
        try {
          const cache = await caches.open(SHELL_CACHE);
          await cache.put(key, response.clone());
        } catch (cacheError) { /* A full device cache must not break online use. */ }
      }
      return response;
    } catch (error) {
      const cached = await caches.match(key);
      if (cached) return cached;
      return new Response(navigation ? '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DROP CODE</title><body><h1>الاتصال بالإنترنت غير متوفر</h1><p>أعد الاتصال ثم افتح الإدارة. الحسابات والدفعات تحتاج اتصالًا لحفظها.</p></body></html>' : '', {status:503,headers:{'Content-Type':navigation?'text/html; charset=utf-8':'text/plain'}});
    }
  })());
});
