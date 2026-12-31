// The offline copy: sw.js against a small make-believe browser and server. Time runs a hundred times faster here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const code = readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), HERE = 'https://example.org/trains/', FILES = ['', 'app.js', 'lib/a.js', 'vendor/map.js', 'data/bart.json', 'scenery/index.json', 'scenery/relief/x-1.pack'];
const wait = ms => new Promise(r => setTimeout(r, ms));

/** A site whose files say which version they are, a browser with one service worker, and a way to open the page in it. */
function world() {
  const on = {}, stores = new Map(), asked = []; let version = 1, tab = 0;
  const site = { slow: () => 0, down: false, packs: ['relief/x-1.pack'] };
  const body = u => u.endsWith('index.json') ? JSON.stringify({ relief: { packs: Object.fromEntries(site.packs.map((p, i) => [i, [p, 1]])) }, version }) : `${u.slice(HERE.length)} v${version}`;
  const get = async url => { url = String(url.url || url); asked.push(url); const text = body(url), late = site.slow(url.slice(HERE.length)); if (late) await wait(late); if (site.down) throw TypeError('offline'); return new Response(text, { status: 200, headers: { 'cache-control': 'max-age=600' } }); };
  const box = m => ({ match: async u => m.get(u.url || u)?.clone(), put: async (u, r) => { m.set(u.url || u, new Response(await r.blob(), r)); }, add: async u => { m.set(u, await get(u)); }, keys: async () => [...m.keys()].map(url => ({ url })), delete: async r => m.delete(r.url || r) });
  const caches = { open: async k => box(stores.get(k) || stores.set(k, new Map()).get(k)), keys: async () => [...stores.keys()], delete: async k => stores.delete(k) };
  Function('self', 'caches', 'fetch', 'location', 'setTimeout', code)({ addEventListener: (k, f) => { on[k] = f; }, skipWaiting() {}, clients: { claim() {} } }, caches, get, { href: HERE + 'sw.js', toString: () => HERE + 'sw.js' }, (f, ms) => setTimeout(f, ms / 100));
  const until = [], marks = {}; const request = async (url, extra) => { let answer = null; on.fetch({ request: { url, method: 'GET', mode: 'no-cors' }, clientId: '', waitUntil: p => until.push(p), respondWith: p => { answer = p; }, ...extra }); if (!answer) return null; const r = await answer; marks[url.slice(HERE.length)] = r.headers.get('cache-control'); return r.text(); };
  return {
    site, asked, marks, kept: () => [...stores.get('trains-1')?.keys() || []].map(u => u.slice(HERE.length)), publish(...packs) { version++; if (packs.length) site.packs = packs; }, request,
    /** Opens the page: its own address first, then its files all at once. Gives what each one was, and tells the worker afterwards as the page does. */
    async open(query = '', files = FILES) {
      const id = 'tab' + ++tab, page = await request(HERE + query, { request: { url: HERE + query, method: 'GET', mode: 'navigate' }, resultingClientId: id });
      const rest = await Promise.all(files.slice(1).map(f => request(HERE + f, { clientId: id }).catch(() => null)));
      await wait(60); until.length = 0; on.message({ data: files.map(f => HERE + f), source: { id }, waitUntil: p => until.push(p) }); await Promise.all(until); return [page, ...rest];
    },
  };
}
const versions = got => got.map(s => s?.match(/v(\d)$|"version":(\d)/)?.slice(1).find(Boolean));

test('after one visit the page opens without a connection, whatever link led to it', async () => {
  const w = world(); await w.open(); w.site.down = true; assert.deepEqual(versions(await w.open('?fbclid=abc')), ['1', '1', '1', '1', '1', '1', '1']);
  const x = world(); await x.open(); await x.open('?fbclid=abc'); x.publish(); await x.open(); x.site.down = true;
  assert.deepEqual(versions((await x.open('?fbclid=abc')).slice(0, 6)), Array(6).fill('2'), 'the newest copy, not the first'); assert.equal(x.kept().filter(u => !u || u[0] === '?').length, 1, 'one copy of the page');
});

test('a new version arrives whole: its library too, and also when one of its files is slow', async () => {
  const w = world(); await w.open(); w.publish(); w.site.slow = u => u === 'lib/a.js' ? 45 : 0;
  assert.deepEqual(versions(await w.open()).slice(0, 5), ['2', '2', '2', '2', '2']);
});

test('on a slow connection the page opens from its kept copy, all of it, and is new the next time', async () => {
  const w = world(); await w.open(); w.publish(); w.site.slow = u => u ? 0 : 45; const got = versions(await w.open()); assert.deepEqual(got.slice(0, 4), ['1', '1', '1', '1'], 'nothing half new');
  w.site.slow = () => 0; w.site.down = true; assert.deepEqual(versions(await w.open()).slice(0, 4), ['2', '2', '2', '2']);
  const x = world(); await x.open(); x.publish(); x.site.slow = u => u ? 0 : 45; const open = x.open(); await wait(50); x.site.down = true; await open; x.site.slow = () => 0;
  assert.deepEqual(versions(await x.open()).slice(0, 4), ['1', '1', '1', '1'], 'cut off half way: still the old one, whole');
});

test('the browser is told to ask again for scripts, so that it never mixes ones it remembers with new ones', async () => {
  const w = world(); await w.open(); await w.open(); for (const f of FILES.slice(0, 4)) assert.equal(w.marks[f], 'no-cache', f); assert.equal(w.marks['scenery/relief/x-1.pack'], 'max-age=600');
  w.site.slow = u => u ? 0 : 45; await w.open(); for (const f of FILES.slice(0, 4)) assert.equal(w.marks[f], 'no-cache', f);
});

test('pictures are asked for once, and dropped when the map no longer names them', async () => {
  const w = world(); await w.open(); const n = w.asked.filter(u => u.endsWith('x-1.pack')).length; await w.open(); assert.equal(w.asked.filter(u => u.endsWith('x-1.pack')).length, n);
  w.publish('relief/x-2.pack'); await w.open('', [...FILES.slice(0, -1), 'scenery/relief/x-2.pack']); assert.deepEqual(w.kept().filter(u => u.endsWith('.pack')), ['scenery/relief/x-2.pack']);
});

test('nothing but the page\'s own files passes through', async () => {
  const w = world(); for (const u of ['https://api.bart.gov/api/etd.aspx', 'https://example.org/', HERE + 'sw.js', HERE + 'sw.js?x']) assert.equal(await w.request(u), null, u);
});
