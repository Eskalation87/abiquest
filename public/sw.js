// Einfacher Offline-Cache (Cache-first für eigene Dateien)
const C = 'abiquest-v1';
self.addEventListener('install', (e) => { self.skipWaiting(); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(C).then(async (c) => {
    try { const r = await fetch(e.request); c.put(e.request, r.clone()); return r; }
    catch { const hit = await c.match(e.request); if (hit) return hit; throw new Error('offline'); }
  }));
});

// Lern-Erinnerung von Prof. Dr. Keet (Web-Push, siehe server/push-worker.js)
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { m = { body: e.data && e.data.text() }; }
  const sounds = ['Miau!', 'Mau…', 'Miauuu?', 'Mrrp?', 'Mau mau…'];
  e.waitUntil(self.registration.showNotification(m.title || 'Prof. Dr. Keet', {
    body: m.body || sounds[Math.floor(Math.random() * sounds.length)],
    icon: './keet.jpg', badge: './keet.jpg', tag: 'keet', renotify: true,
    data: { url: m.url || './' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if ('focus' in c) { c.navigate?.(target).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(target);
  }));
});
