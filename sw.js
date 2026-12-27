// ごはんどうしよ：共有を受け取る係 ＋ 電波がないときも開けるようにする係
// 同じ住所（github.io）にある他のアプリのデータやキャッシュには触りません
const PREFIX = 'gohandoushiyo-';
const CACHE = PREFIX + 'v1';
const SHELL = ['./', 'manifest.json', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' }))))));
});
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

function saveShare(data) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('gohandoushiyo-share', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('share');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('share', 'readwrite');
      tx.objectStore('share').put(data, 'latest');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

async function receive(request) {
  const home = self.registration.scope;
  try {
    const form = await request.formData();
    const files = form.getAll('photos').filter((f) => typeof f !== 'string' && f.size > 0);
    const photos = [];
    for (const f of files.slice(0, 3)) photos.push({ type: f.type, data: await f.arrayBuffer() });
    await saveShare({
      title: String(form.get('title') || ''), text: String(form.get('text') || ''), url: String(form.get('url') || ''),
      photos, photoCount: files.length, time: Date.now()
    });
    return Response.redirect(home + '?shared=1', 303);
  } catch (err) {
    return Response.redirect(home + '?shared=error', 303);
  }
}

// 画面の本体：まず新しいものを取りに行き、だめなら（または遅ければ）しまってあるものを出す
async function networkFirst(key, url) {
  const cache = await caches.open(CACHE);
  const net = fetch(url, { cache: 'no-cache' }).then((r) => { if (r.ok) cache.put(key, r.clone()); return r; });
  net.catch(() => {});
  const old = await cache.match(key);
  if (!old) return net;
  const late = new Promise((r) => setTimeout(() => r(old), 4000));
  return Promise.race([net.catch(() => old), late]);
}
async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok || r.type === 'opaque') cache.put(req, r.clone());
  return r;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const scope = self.registration.scope;
  if (req.method === 'POST' && req.url.startsWith(scope + 'share-target')) { e.respondWith(receive(req)); return; }
  if (req.method !== 'GET') return;
  const host = new URL(req.url).hostname;
  if (host === 'fonts.googleapis.com' || host === 'fonts.gstatic.com') { e.respondWith(cacheFirst(req)); return; }
  if (!req.url.startsWith(scope)) return;
  if (req.mode === 'navigate') e.respondWith(networkFirst(scope, scope));
  else if (/\.png$/.test(new URL(req.url).pathname)) e.respondWith(cacheFirst(req));
  else e.respondWith(networkFirst(req, req.url));
});
