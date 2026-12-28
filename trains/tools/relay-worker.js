// A Cloudflare Worker (free plan) that passes live reports on to the page, for the feeds a browser may not read itself.
//   /bart      BART's trip feed, as it is
//   /caltrain  Caltrain's train positions, as they are
//   /rest      from 511.org's feed of the whole region, only what the page draws: SMART, Muni rail and cable cars, VTA light rail, ferries
//
// 511.org gives one key 60 requests an hour. Cloudflare's cache is separate in every city, so a single Durable Object ("Gate") does all
// the asking and remembers when it last did. The key is a secret named KEY_511: it is never sent on, logged, or part of an error.
//
// To put it online: a folder with this file and a wrangler.toml holding
//   name = "trains"
//   main = "relay-worker.js"
//   compatibility_date = "2026-12-01"
//   durable_objects.bindings = [{ name = "GATE", class_name = "Gate" }]
//   migrations = [{ tag = "v1", new_sqlite_classes = ["Gate"] }]
// then: npx wrangler deploy, and: npx wrangler secret put KEY_511
const OPEN = {
  '/bart': { url: 'https://api.bart.gov/gtfsrt/tripupdate.aspx', type: 'application/x-protobuf', keep: 15 },
  '/caltrain': { url: 'https://www.caltrain.com/files/rt/vehiclepositions/CT.json', type: 'application/json', keep: 20 },
};
const EVERY = 65, REST = 'https://api.511.org/transit/vehiclepositions?agency=RG&api_key=';
const HEAD = { 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' };

const RAIL = new Set(['J', 'K', 'L', 'M', 'N', 'T', 'F', 'CA', 'PH', 'PM']), LIGHT = /^(blue|green|ora?nge)( line)?$/i, BOATS = /^(TRIA|AISF|TBSF|LSSF|SSSF|OAS|HB|OA|RCH|SEA|SSF|VJO)(-\d+)?$/;
const mine = (agency, route) => agency === 'SA' || agency === 'GF' || agency === 'SB' || (agency === 'SF' ? RAIL.has(route) : agency === 'SC' ? LIGHT.test(route) : agency === 'GG' ? BOATS.test(route)
  : !agency && (RAIL.has(route) || LIGHT.test(route) || BOATS.test(route) || /^smart$/i.test(route)));

/** Keeps the header and the vehicles the page can use, copying bytes and decoding only the two or three short ids that decide. Throws if it is not a whole GTFS-realtime feed. */
export function sift(b) {
  let i = 0;
  const varint = () => { let r = 0, m = 1, c; do { c = b[i++]; if (c === undefined) throw Error('cut short'); r += (c & 127) * m; m *= 128; } while (c & 128); return r; };
  // Steps over one field: leaves its number, and for text and nested messages where the content starts and ends.
  let field, from, to;
  const step = end => {
    const k = varint(), w = k & 7; field = k >>> 3; from = to = 0;
    if (w === 0) varint(); else if (w === 1) i += 8; else if (w === 5) i += 4; else if (w === 2) { to = varint(); from = i; to += from; i = to; } else throw Error('not a feed');
    if (i > end) throw Error('cut short');
  };
  const inside = (want, a, z) => { i = a; while (i < z) { step(z); if (field === want && to) return [from, to]; } return null; };
  const text = s => { let t = ''; if (s) for (let j = s[0]; j < s[1]; j++) t += String.fromCharCode(b[j]); return t; };
  const keep = []; let size = 0, head = false;
  while (i < b.length) {
    const start = i; step(b.length); const end = i, a = from; let ok = false;
    if (field === 1) ok = head = true;
    else if (field === 2) {
      const vehicle = inside(4, a, end), trip = vehicle && inside(1, ...vehicle);
      if (trip) {
        const route = text(inside(5, ...trip)), named = /^([A-Z][A-Z0-9]):/, own = named.exec(route) || named.exec(text(inside(1, ...trip))) || named.exec(text(inside(1, a, end)));
        ok = mine(own ? own[1] : '', route.replace(named, ''));
      }
    }
    i = end; if (ok) { keep.push([start, end]); size += end - start; }
  }
  if (!head) throw Error('not a feed');
  const out = new Uint8Array(size); let at = 0; for (const [s, e] of keep) { out.set(b.subarray(s, e), at); at += e - s; }
  return out;
}

/** The one place that asks 511.org: at most every 65 seconds, and ever more rarely (up to 15 minutes) while it fails. */
export class Gate {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
  async fetch() {
    this.state ||= await this.ctx.storage.get('state') || { asked: 0, fails: 0, got: 0, body: null };
    const now = Date.now() / 1000, s = this.state, wait = Math.min(900, EVERY * 2 ** s.fails);
    if (now - s.asked >= wait && !this.asking && this.env.KEY_511) this.asking = this.ask(now).finally(() => { this.asking = null; });
    await this.asking;
    // The last good feed is still worth having for a while; the page judges its age by the feed's own clock.
    return s.body && Date.now() / 1000 - s.got < 240 ? new Response(s.body) : new Response(null, { status: 503 });
  }
  async ask(now) {
    const s = this.state; s.asked = now; s.fails++; await this.ctx.storage.put('state', s); // counted before asking, so nothing that goes wrong can ask twice
    try {
      const r = await fetch(REST + this.env.KEY_511, { signal: AbortSignal.timeout(12000) });
      if (!r.ok) return;
      s.body = sift(new Uint8Array(await r.arrayBuffer())); s.got = now; s.fails = 0; await this.ctx.storage.put('state', s);
    } catch { /* its message could hold the address, and the address holds the key */ }
  }
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url), open = Object.hasOwn(OPEN, pathname) ? OPEN[pathname] : null;
    if (!open && pathname !== '/rest') return new Response('Not found', { status: 404, headers: HEAD });
    if (request.method !== 'GET') return new Response('Only GET', { status: 405, headers: { ...HEAD, Allow: 'GET' } });
    const slot = new Request('https://relay.invalid' + pathname), hit = await caches.default.match(slot), pass = r => r.headers.has('X-Down') ? new Response('Feed unavailable', { status: 503, headers: HEAD }) : r;
    if (hit) return pass(hit);
    let r = null;
    try { r = open ? await fetch(open.url, { signal: AbortSignal.timeout(12000) }) : await env.GATE.get(env.GATE.idFromName('511')).fetch('https://gate.invalid/'); } catch { /* down */ }
    const keep = open ? open.keep : 15;
    const out = r?.ok ? new Response(r.body, { headers: { ...HEAD, 'Content-Type': open ? open.type : 'application/x-protobuf', 'Cache-Control': `public, max-age=${keep}` } })
      : new Response(null, { headers: { ...HEAD, 'X-Down': '1', 'Cache-Control': 'public, max-age=30' } }); // kept too, so an outage is not asked about by every visitor
    ctx.waitUntil(caches.default.put(slot, out.clone()));
    return pass(out);
  },
};
