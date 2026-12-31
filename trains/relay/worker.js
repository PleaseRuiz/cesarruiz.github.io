// A Cloudflare Worker (free plan) that passes live reports on to the page, for the feeds a browser may not read itself.
//   /bart  BART's trip feed, as it is
//   /rest  from 511.org's feed of the whole region, only what the page draws: Caltrain, SMART, Muni rail and cable cars, VTA light rail, ferries
//   /      in plain words, whether these two work
//
// However many visitors there are, the railroads' servers see one: a single Durable Object ("Gate") does all the asking and remembers when
// it last did. Cloudflare's shared cache would not do; it is separate in every city and does nothing on a workers.dev address. 511.org gives
// one key 60 requests an hour. The key is a secret named KEY_511: it is never sent on, logged, or part of an error.
// How to put it online: ../README.md
const FEEDS = { // every: seconds between two requests; url: where, or nothing when there is no key; keep: what to pass on
  '/bart': { name: 'BART', every: 15, url: () => 'https://api.bart.gov/gtfsrt/tripupdate.aspx', keep: b => b },
  '/rest': { name: '511.org', every: 65, url: env => env.KEY_511?.trim() && 'https://api.511.org/transit/vehiclepositions?agency=RG&api_key=' + encodeURIComponent(env.KEY_511.trim()), keep: b => sift(b) },
};
const PAGES = /^https:\/\/cesarruiz\.com$|^http:\/\/localhost(:\d+)?$/; // the sites that may read the answers: the page, and a copy of it on your own computer
const head = r => { const from = r.headers.get('Origin'); return { 'Access-Control-Allow-Origin': PAGES.test(from) ? from : 'https://cesarruiz.com', Vary: 'Origin', 'X-Content-Type-Options': 'nosniff' }; };

const RAIL = new Set(['J', 'K', 'L', 'M', 'N', 'T', 'F', 'CA', 'PH', 'PM']), LIGHT = /^(blue|green|ora?nge)( line)?$/i, BOATS = /^(TRIA|AISF|TBSF|LSSF|SSSF|OAS|HB|OA|RCH|SEA|SSF|VJO)(-\d+)?$/;
const mine = (agency, route) => agency === 'CT' || agency === 'SA' || agency === 'GF' || agency === 'SB' || (agency === 'SF' ? RAIL.has(route) : agency === 'SC' ? LIGHT.test(route) : agency === 'GG' ? BOATS.test(route)
  : !agency && (RAIL.has(route) || LIGHT.test(route) || BOATS.test(route) || /^(smart$|local\b|limited$|express$|south county$)/i.test(route)));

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

const TROUBLE = { 0: 'It does not answer.', 200: 'What it sends is not a list of trains.', 429: 'It has been asked too often.' }, BAD_KEY = 'It refuses the key. Is there a typing mistake in it?', KEYED = { 401: BAD_KEY, 403: BAD_KEY, 429: 'It has been asked too often with this key. Is the key in use elsewhere?' }; // BART's needs no key
/** How a feed is doing, for whoever set the relay up and opens its address. */
function health(path, s, env) {
  const { every, url } = FEEDS[path], now = Date.now() / 1000;
  if (!url(env)) return 'no key yet. In Cloudflare, give this Worker a secret named KEY_511 that holds it.';
  if (!s.fails) return `works. Last heard ${Math.round(now - s.got)} seconds ago.`;
  return `does not work. ${(path === '/rest' && KEYED[s.said]) || TROUBLE[s.said] || `It answers with error ${s.said}.`} Next try in ${Math.max(1, Math.ceil((s.asked + pause(s, every) - now) / 60))} min.`;
}
const pause = (s, every) => Math.min(900, every * 2 ** s.fails); // seconds from one request to the next
const mark = s => { let h = 5381; for (const c of s) h = (h * 33 ^ c.charCodeAt()) >>> 0; return h; }; // changes when the key does, and says nothing about it

/** The one place that asks the railroads: each feed no more often than its share, and ever more rarely (up to 15 minutes) while it fails. */
export class Gate {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; this.feeds = {}; this.asking = {}; }
  async fetch(request) {
    const { pathname: path } = new URL(request.url);
    if (path === '/') { let say = 'The relay is running.\n\n'; for (const p in FEEDS) say += `${FEEDS[p].name}: ${health(p, await this.feed(p), this.env)}\n`; return new Response(say + "\nThis page's own address belongs in RELAY in trains/settings.js.\n"); }
    const s = await this.feed(path);
    // The last good feed is still worth having for a while; the page judges its age by the feed's own clock.
    return s.body && Date.now() / 1000 - s.got < 240 ? new Response(s.body) : new Response(null, { status: 503 });
  }
  /** What is known of a feed, after asking for it once more if its time has come. */
  async feed(path) {
    const { every, url, keep } = FEEDS[path], now = Date.now() / 1000, from = url(this.env), s = this.feeds[path] ||= await this.ctx.storage.get(path) || { asked: 0, fails: 0, got: 0, body: null };
    if (from && s.mark !== mark(from)) { s.mark = mark(from); s.fails = s.asked = 0; } // a corrected key is tried at once, whatever came of the wrong one
    if (from && !this.asking[path] && now - s.asked >= pause(s, every)) this.asking[path] = this.ask(path, s, from, keep, now).finally(() => { this.asking[path] = null; });
    await this.asking[path]; return s;
  }
  async ask(path, s, from, keep, now) {
    s.asked = now; s.fails++; s.said = 0; await this.ctx.storage.put(path, s); // counted before asking, so nothing that goes wrong can ask twice
    try {
      const r = await fetch(from, { signal: AbortSignal.timeout(12000) }); s.said = r.status; if (r.ok) { s.body = keep(new Uint8Array(await r.arrayBuffer())); s.got = now; s.fails = 0; }
    } catch { /* its message could hold the address, and the address holds the key */ }
    await this.ctx.storage.put(path, s);
  }
}

const held = new Map(); // answers kept for a few seconds in this machine's own memory, so that a crowd of visitors does not all go to the gate

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url), now = Date.now(), HEAD = head(request), front = pathname === '/';
    if (!front && !Object.hasOwn(FEEDS, pathname)) return new Response('Not found', { status: 404, headers: HEAD });
    if (request.method !== 'GET') return new Response('Only GET', { status: 405, headers: { ...HEAD, Allow: 'GET' } });
    let h = held.get(pathname);
    if (!(h?.until > now)) {
      let body = null;
      try { const r = await env.GATE.get(env.GATE.idFromName('one')).fetch('https://gate.invalid' + pathname); if (r.ok) body = await r.arrayBuffer(); } catch { /* down */ }
      held.set(pathname, h = { body, until: now + (front ? 5000 : body ? 10000 : 30000) });
    }
    return h.body ? new Response(h.body, { headers: { ...HEAD, 'Content-Type': front ? 'text/plain; charset=utf-8' : 'application/x-protobuf', 'Cache-Control': front ? 'no-store' : 'public, max-age=10' } }) : new Response('Feed unavailable', { status: 503, headers: HEAD });
  },
};
