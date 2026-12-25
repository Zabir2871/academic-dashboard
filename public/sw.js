// Opens the app without a network and shows reminders. Raise the number when you change this file.
const CACHE = 'khata-3';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/icon-192.png'])).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  if (u.pathname.startsWith('/_next/static/') || /\.(png|woff2?)$/.test(u.pathname)) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; })));
  } else if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put('/', copy)); } return r; }).catch(() => caches.match('/')));
  }
});
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || 'Khata', { body: d.body || '', icon: '/icon-192.png', badge: '/badge.png', tag: d.tag, renotify: !!d.tag, data: { url: d.url || '/', plan: d.plan }, actions: d.plan ? [{ action: 'plan', title: 'Plan study time' }] : [] }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.action === 'plan' && e.notification.data.plan) || e.notification.data.url;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => { const w = list[0]; if (w) { await w.focus(); return w.navigate(new URL(url, location.origin).href).catch(() => self.clients.openWindow(url)); } return self.clients.openWindow(url); }));
});
