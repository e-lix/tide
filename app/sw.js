// Fresh files when online, saved copies when offline or on a slow connection.
const CACHE = 'tide-files';
const FILES = ['./', 'app.css', 'app.js', 'logic.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  const key = request.mode === 'navigate' ? './' : request;
  const saved = caches.match(key, { ignoreSearch: true });
  const fresh = fetch(request, { cache: 'no-cache' }).then(async (res) => {
    if (res.ok && !res.redirected) await (await caches.open(CACHE)).put(key, res.clone());
    return res;
  });
  e.waitUntil(fresh.catch(() => {}));
  const slow = new Promise((r) => { setTimeout(r, 2500); }).then(() => saved);
  e.respondWith(Promise.race([fresh, slow.then((s) => s || fresh)]).catch(async () => (await saved) || Response.error()));
});
