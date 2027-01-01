// Lets the app open without a connection: the page comes from the network when there is one and from the cache when not,
// built files (their names contain a hash) always from the cache. Tasks are none of its business: lib/client/sync.ts
// keeps them.
const CACHE = 'app-v2';
const MOST = 150; // files of earlier versions are pushed out by newer ones
const PATIENCE_MS = 4000;

const isBuilt = ({ pathname }) => pathname.startsWith('/_next/static/');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function keep(cache, key, response) {
  if (!response.ok || response.redirected) return;
  await cache.put(key, response);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MOST)).map((old) => cache.delete(old)));
}

async function openPage(event, { pathname }) {
  const cache = await caches.open(CACHE);
  const fresh = fetch(event.request).then((response) => {
    event.waitUntil(keep(cache, pathname, response.clone()));
    return response;
  });
  const saved = await cache.match(pathname);
  if (!saved) return fresh.catch(async () => (await cache.match('/')) ?? Response.error());
  fresh.catch(() => {});
  return Promise.race([fresh, pause(PATIENCE_MS).then(() => saved)]).catch(() => saved);
}

async function openFile(event) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(event.request, { ignoreVary: true });
  if (saved) return saved;
  const response = await fetch(event.request);
  event.waitUntil(keep(cache, event.request.url, response.clone()));
  return response;
}

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  const clean = async () => {
    for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  };
  event.waitUntil(clean());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (event.request.mode === 'navigate') event.respondWith(openPage(event, url));
  else if (isBuilt(url)) event.respondWith(openFile(event));
});

// The page lists what it has loaded before this worker existed.
self.addEventListener('message', (event) => {
  const add = async (url) => {
    const cache = await caches.open(CACHE);
    const { pathname } = new URL(url, location.origin);
    if (pathname !== '/' && (await cache.match(url))) return;
    await keep(cache, pathname === '/' ? '/' : url, await fetch(url));
  };
  event.waitUntil(Promise.allSettled(event.data.map(add)));
});
