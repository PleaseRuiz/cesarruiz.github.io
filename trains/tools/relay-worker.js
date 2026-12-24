// A Cloudflare Worker that lets the page read live Caltrain and SMART reports. (BART needs no relay.)
//   /caltrain  Caltrain train positions from 511.org
//   /smart     SMART train positions from 511.org
// The 511.org key is stored as a secret named KEY_511 and is never sent to the page.
// 511 allows 60 requests an hour for one key; two feeds, each fetched at most every 150 seconds, use 48.
const FEEDS = {
  '/caltrain': { url: k => `https://api.511.org/transit/vehiclepositions?agency=CT&api_key=${k}`, keep: 150 },
  '/smart': { url: k => `https://api.511.org/transit/vehiclepositions?agency=SA&api_key=${k}`, keep: 150 },
};
const HEAD = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/x-protobuf' };

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname, feed = FEEDS[path];
    if (!feed || request.method !== 'GET') return new Response('Not found', { status: 404 });
    const slot = new Request('https://relay.invalid' + path), hit = await caches.default.match(slot);
    if (hit) return hit;
    let out;
    try {
      const r = await fetch(feed.url(env.KEY_511), { signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw Error(r.status);
      out = new Response(await r.arrayBuffer(), { headers: { ...HEAD, 'Cache-Control': `public, max-age=${feed.keep}` } });
    } catch {
      // Kept too, so an outage does not burn through the hourly allowance. The reason is not passed on: it could show the key.
      out = new Response('Feed unavailable', { status: 200, headers: { ...HEAD, 'X-Feed': 'down', 'Cache-Control': `public, max-age=${feed.keep}` } });
    }
    ctx.waitUntil(caches.default.put(slot, out.clone()));
    return out;
  },
};
