// Lets the map open again without a connection: keeps a copy of the page's own files as they are used. Live reports are never kept.
const STORE = 'trains-1', HERE = new URL('./', location).href;
const own = u => u.startsWith(HERE) && !u.endsWith('/sw.js');
const lasting = u => /\.(pack|woff2|png|webp)$|\/vendor\//.test(new URL(u).pathname); // these get a new name when they change

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('trains-') && k !== STORE) await caches.delete(k);
  await self.clients.claim();
})()));

// Fresh from the network while there is one (a server's "not modified" costs next to nothing), the kept copy when there is not.
async function answer(req, stay) {
  const box = await caches.open(STORE), kept = await box.match(req, { ignoreSearch: true });
  if (kept && lasting(req.url)) return kept;
  const net = fetch(req.url, { cache: 'no-cache' }).then(r => { if (r.ok) stay(box.put(req.url, r.clone())); return r; });
  if (!kept) return net;
  return Promise.race([net.then(r => r.ok ? r : kept), new Promise(ok => setTimeout(ok, 3000, kept))]).catch(() => kept);
}
self.addEventListener('fetch', e => { if (e.request.method === 'GET' && own(e.request.url)) e.respondWith(answer(e.request, p => e.waitUntil(p.catch(() => {})))); });

// The first visit loads its files before this script is in charge; the page then sends their addresses so that they are kept too.
self.addEventListener('message', e => {
  const list = Array.isArray(e.data) ? e.data.filter(u => typeof u === 'string' && own(u)) : [];
  e.waitUntil((async () => {
    const box = await caches.open(STORE); for (const u of list) if (!await box.match(u)) await box.add(u).catch(() => {});
    // Bundles of map pictures that a newer index no longer names would never be used again.
    const index = await (await box.match(HERE + 'scenery/index.json'))?.json().catch(() => null); if (!index) return;
    const named = new Set(Object.values(index).flatMap(s => Object.values(s.packs || {}).map(p => HERE + 'scenery/' + p[0])));
    for (const r of await box.keys()) if (r.url.endsWith('.pack') && !named.has(r.url)) await box.delete(r);
  })());
});
