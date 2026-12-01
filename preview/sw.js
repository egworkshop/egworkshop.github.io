const VER = 'cepv-1796165333';
const CORE = ['./', 'index.html', 'app.js?v=1796165333', 'th.js?v=1796165333', 'th2.js?v=1796165333', 'hairline.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VER).then(c => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('cepv-') && k !== VER).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
    const u = new URL(e.request.url);
    if (e.request.method !== 'GET' || u.origin !== location.origin) return;
    if (e.request.mode === 'navigate') {
        e.respondWith(fetch(e.request).then(r => { const cl = r.clone(); caches.open(VER).then(c => c.put('index.html', cl)); return r; }).catch(() => caches.match('index.html')));
        return;
    }
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(r => {
        if (r.ok && /\/(p\d+|th2?|app|hairline|tex\/)/.test(u.pathname)) { const cl = r.clone(); caches.open(VER).then(c => c.put(e.request, cl)); }
        return r;
    })));
});
