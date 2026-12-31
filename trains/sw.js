// Lets the map open again without a connection: keeps a copy of the page's own files as they are used. Live reports are never kept.
const STORE = 'trains-1', HERE = new URL('./', location).href, PATIENCE = 3000;
const bare = u => u.split(/[?#]/)[0]; // apps add tags of their own to a shared link: it is the same page
const own = u => u.startsWith(HERE) && bare(u) !== HERE + 'sw.js';
const lasting = u => /\.(pack|woff2)$/.test(u); // these get a new name when they change
const bulk = u => /^(data|scenery)\//.test(u.slice(HERE.length)); // timetables and pictures: each is good on its own, old or new
const old = new Set(); // pages that had to open from the kept copy. Their scripts come from it too: half old and half new would not run

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('trains-') && k !== STORE) await caches.delete(k);
  await self.clients.claim();
})()));

// Scripts are handed over with "ask again next time": the server lets a browser remember them for ten minutes, and it would mix the ones it remembers with new ones.
const hand = (r, url) => lasting(url) || bulk(url) ? r : new Response(r.body, { status: r.status, statusText: r.statusText, headers: [...r.headers].filter(([k]) => k !== 'cache-control').concat([['cache-control', 'no-cache']]) });

// Fresh from the network while there is one (a server's "not modified" costs next to nothing), the kept copy when there is not, or when it is too slow.
async function answer(e, url) {
  const box = await caches.open(STORE), kept = await box.match(url), page = e.request.mode === 'navigate'; let took = false;
  if (kept && (lasting(url) || old.has(e.clientId))) return kept;
  const net = fetch(url, { cache: 'no-cache' });
  e.waitUntil(net.then(r => r.ok && !(took && page) && box.put(url, r.clone())).catch(() => {}));
  if (!kept) return net;
  const first = await Promise.race([net.catch(() => null), ...page || bulk(url) ? [new Promise(ok => setTimeout(ok, PATIENCE))] : []]);
  if (first?.ok) return first;
  took = true; if (page) old.add(e.resultingClientId);
  return kept;
}
self.addEventListener('fetch', e => { if (e.request.method === 'GET' && own(e.request.url)) e.respondWith(answer(e, bare(e.request.url)).then(r => hand(r, bare(e.request.url)))); });

// The page sends the addresses of the files it has loaded. On a first visit they came before this script was in charge, so they are kept now.
self.addEventListener('message', e => {
  const list = Array.isArray(e.data) ? [...new Set(e.data.filter(u => typeof u === 'string' && own(u)).map(bare))] : [];
  e.waitUntil((async () => {
    const box = await caches.open(STORE), missing = []; for (const u of list) if (!await box.match(u)) missing.push(u);
    for (const u of missing) await box.add(u).catch(() => {});
    if (old.delete(e.source?.id)) try { // it opened from the kept copy: get the new one for next time, all of it or none of it
      const got = await Promise.all(list.filter(u => !lasting(u) && !bulk(u)).map(async u => { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw r; return [u, new Response(await r.blob(), r)]; }));
      for (const [u, r] of got) await box.put(u, r);
    } catch {}
    // Bundles of map pictures that a newer index no longer names would never be used again.
    const index = await (await box.match(HERE + 'scenery/index.json'))?.json().catch(() => null); if (!index) return;
    const named = new Set(Object.values(index).flatMap(s => Object.values(s.packs || {}).map(p => HERE + 'scenery/' + p[0])));
    for (const r of await box.keys()) if (r.url.endsWith('.pack') && !named.has(r.url)) await box.delete(r);
  })());
});
