// hansport 1a33b31cd6 / Daten 8d76d46ca8203577a7df
const APP = 'hs-app2-1a33b31cd6', DATA = 'hs-data-8d76d46ca8203577a7df';
self.addEventListener('install', (e) => { self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil((async () => { for (const k of await caches.keys()) if (k !== APP && k !== DATA) await caches.delete(k); await self.clients.claim(); })()); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname === '/login.html' || u.pathname === '/login.js') return;
  if (u.pathname === '/app-1a33b31cd6.js') {
    e.respondWith((async () => { const c = await caches.open(APP); const hit = await c.match(e.request); if (hit) return hit; const r = await fetch(e.request); if (r.ok && !r.redirected) c.put(e.request, r.clone()); return r; })());
    return;
  }
  if (u.pathname.startsWith('/map/') || u.pathname.startsWith('/rel/') || u.pathname.startsWith('/icons/')) {
    e.respondWith((async () => { const c = await caches.open(DATA); const hit = await c.match(e.request); if (hit) return hit; const r = await fetch(e.request); if (r.ok && !r.redirected) c.put(e.request, r.clone()); return r; })());
    return;
  }
  if (e.request.mode === 'navigate' || u.pathname === '/' || u.pathname === '/index.html') {
    e.respondWith((async () => {
      const c = await caches.open(APP);
      try { const r = await fetch(e.request); if (r.ok && !r.redirected && new URL(r.url).pathname !== '/login.html') c.put('/', r.clone()); return r; }
      catch (x) { return (await c.match('/')) || Response.error(); }
    })());
  }
});
// Mitteilungen (Bereitschaft am Morgen, Test): anzeigen und beim Antippen hansport öffnen
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: 'hansport', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'hansport', { body: d.body || '', tag: d.tag || 'hansport', icon: '/icons/silber-192.png', badge: '/icons/silber-192.png', data: { url: d.url || '/#heute' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/#heute', self.location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) if (new URL(c.url).origin === self.location.origin) { await c.focus(); try { await c.navigate(url); } catch (x) { /* egal */ } return; }
    await self.clients.openWindow(url);
  })());
});
