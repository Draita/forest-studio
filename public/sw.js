// Cache-first service worker: repeat visits and offline start come from Cache Storage, without the network.
// Versioned CDN files (name@x.y.z) never change, so they are cache-only once stored. Same-origin files (index.html, assets/, vendor/)
// are answered from the cache too, then refreshed in the background (a 304 when unchanged), so a deploy shows on the next visit.
// ponytail: no precache list or cache versioning; the page adds what it loaded before this worker took over (index.html).
const C = 'fs1';
addEventListener('install', () => skipWaiting());
addEventListener('activate', e => e.waitUntil(clients.claim()));
addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || r.headers.has('range') || !u.protocol.startsWith('http')) return;
  const own = u.origin === location.origin;
  e.respondWith(caches.open(C).then(async c => {
    const hit = await c.match(r, { ignoreSearch: own && r.mode === 'navigate' });
    const net = fetch(r, own ? { cache: 'no-cache' } : undefined).then(res => (res.ok && res.type !== 'opaque' && c.put(r, res.clone()), res));
    if (!hit) return net;
    if (own || !/@\d/.test(u.pathname)) e.waitUntil(net.catch(() => {}));
    return hit;
  }));
});
