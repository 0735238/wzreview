// 王者复盘 Service Worker：缓存应用壳，离线也能打开（页面缓存优先返回，后台更新）
const CACHE = 'wz-review-v29';
const ICONS = [
  './manifest.json',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];
const SCOPE = self.registration.scope;
const INDEX_URL = new URL('./index.html', SCOPE).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 绕过 HTTP 缓存强制取最新首页，避免 GitHub Pages 的 max-age 缓存旧页面
    const res = await fetch(INDEX_URL + '?v=' + Date.now(), { cache: 'reload' });
    if (!res || !res.ok) throw new Error('index prefetch failed');
    await cache.put(INDEX_URL, res.clone());
    await cache.put(new URL('./', SCOPE).href, res.clone());
    await cache.addAll(ICONS);
  })().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // sw.js 自身永远走网络
  if (url.pathname.endsWith('/sw.js')) return;

  // 页面导航：缓存优先秒开，同时后台联网更新缓存（下次打开生效）
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = (await cache.match(INDEX_URL)) || (await cache.match(new URL('./', SCOPE).href));
      const network = fetch(req, { cache: 'no-store' })
        .then(async (res) => {
          if (res && res.ok) {
            const copy = res.clone();
            await cache.put(INDEX_URL, copy);
          }
          return res;
        })
        .catch(() => null);
      if (cached) {
        event.waitUntil(network);
        return cached;
      }
      const res = await network;
      return res || Response.error();
    })());
    return;
  }

  // 静态资源：缓存优先，同时后台更新
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) {
        event.waitUntil(fetch(req).then((res) => {
          if (res && res.ok) return caches.open(CACHE).then((cache) => cache.put(req, res.clone()));
        }).catch(() => {}));
        return cached;
      }
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});
