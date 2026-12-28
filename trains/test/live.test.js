// Live reports and alerts, against short pieces of recorded feeds (the evening of Dec 23, 2026) and made-up ones. No network.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { system, runsOn, out, plan, apply, where } from '../lib/engine.js';
import { SYSTEMS, line } from '../lib/look.js';
import { at as along, shift, nearest, RAD } from '../lib/geo.js';
import { serviceDay, dayOf } from '../lib/time.js';
import { bartBoard, parse, tripFeed, gpsFeed, stationBoards, amtraker, vehicles, liveFeeds } from '../lib/live.js';
import { bartAlerts, caltrainAlerts, clean, serviceAlerts, stationsIn } from '../lib/alerts.js';
import relay, { Gate, sift } from '../tools/relay-worker.js';

const file = f => readFileSync(new URL(f, import.meta.url)), json = f => JSON.parse(file(f));
const load = key => system(SYSTEMS.find(s => s.key === key), json(`../data/${key}.json`));
const rest = () => new Promise(setImmediate), clone = o => structuredClone(o);
const moment = (ymd, h) => dayOf(ymd).zero + h * 3600;

// --- a small protobuf writer, for made-up feeds
const varint = n => { const o = []; do { o.push(n % 128 + (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return o; };
const put = (f, x) => typeof x === 'number' ? [...varint(f * 8), ...varint(x)] : x instanceof Float32Array ? [...varint(f * 8 + 5), ...new Uint8Array(x.buffer)] : (x = typeof x === 'string' ? [...new TextEncoder().encode(x)] : x, [...varint(f * 8 + 2), ...varint(x.length), ...x]);
const msg = o => Object.entries(o).flatMap(([f, x]) => x === undefined ? [] : put(+f, x)), float = x => new Float32Array([x]);
const vehicle = v => put(2, msg({ 1: v.entity || v.id, 4: msg({ 1: msg({ 1: v.trip, 5: v.route }), 2: msg({ 1: float(v.at[1]), 2: float(v.at[0]), 3: v.bearing === undefined ? undefined : float(v.bearing) }), 5: v.time, 8: msg({ 1: v.id }) }) }));
const feed = (time, list) => new Uint8Array([...put(1, msg({ 1: '2.0', 3: time })), ...list.flatMap(vehicle)]);

test('BART board: each train finds its run, and the windows narrow to the true time', () => {
  const { polls, trips } = json('fixtures/bart_board.json'), sys = load('bart'), read = bartBoard(sys); let before = null, live;
  for (const p of polls) {
    live = read(p, p.at);
    assert.ok(live.trips.size > 15, 'most Yellow and Blue trains are found');
    if (before) for (const id of before) assert.ok(live.trips.has(id), 'no train is swapped or lost between polls');
    before = [...live.trips.keys()];
  }
  sys.live = live; apply(sys); const last = polls[polls.length - 1].at, runs = new Map(out(runsOn(sys, last), last).map(r => [r.trip[0], r])), err = [];
  for (const [id, stops] of Object.entries(trips)) for (const [stop, dep] of stops) { const r = runs.get(id), s = live.trips.get(id)?.stops.find(s => r?.pat.ids[s.k] === stop); if (s?.dep && dep) err.push(Math.abs(s.dep - dep)); }
  err.sort((a, b) => a - b); assert.ok(err.length > 15); assert.ok(err[err.length >> 1] < 12, `median ${err[err.length >> 1]} s`); assert.ok(err[Math.floor(err.length * .9)] < 60);
  assert.ok(live.trips.get(before[0]).cars > 0);
});

test('BART board: a train missing from one poll stays, a cancelled one goes, an old or empty board is no news', () => {
  const { polls } = json('fixtures/bart_board.json'), sys = load('bart'), read = bartBoard(sys), n = read(polls[0], polls[0].at).trips.size;
  const gap = clone(polls[1]); gap.root.station = [];
  assert.equal(read(gap, gap.at).trips.size, n);
  const off = clone(polls[2]); for (const s of off.root.station) for (const e of s.etd) for (const x of e.estimate) x.cancelflag = '1';
  const cut = read(off, off.at).trips; assert.ok([...cut.values()].filter(r => r.cancelled).length > 15);
  sys.live = { trips: cut }; apply(sys); assert.ok(runsOn(sys, off.at).some(r => r.cancelled));
  assert.ok([...read(polls[3], polls[3].at).trips.values()].every(r => !r.cancelled), 'and comes back');
  assert.throws(() => read(polls[4], polls[4].at + 900), /old/);
  assert.equal(bartBoard(load('bart'))({ root: { date: '12/24/2026', time: '12:00:05 AM PST', message: '' } }, Date.UTC(2026, 11, 24, 8, 0, 9) / 1000).time, Date.UTC(2026, 11, 24, 8, 0, 5) / 1000);
});

test('BART board after midnight: a train of the day before is still that day\'s', () => {
  const sys = load('bart'), t = moment('20261223', 24.05), i = sys.stations.findIndex(s => s[3] === 'EMBR');
  const list = runsOn(sys, t).flatMap(r => { const k = r.pat.stops.indexOf(i); return k > 0 && k < r.D.length - 1 && r.D[k] > t && r.D[k] < t + 1500 && !sys.routes[r.pat.route][0].startsWith('Grey') ? [[r, k]] : []; });
  assert.ok(list.length > 2);
  const etd = list.map(([r, k]) => { const [color, way] = sys.routes[r.pat.route][0].split('-'); return { abbreviation: 'X', estimate: [{ minutes: String(Math.round((r.D[k] + 60 - t) / 60)), direction: way === 'N' ? 'North' : 'South', color: color.toUpperCase(), length: '6', delay: '0', cancelflag: '0' }] }; });
  const live = bartBoard(sys)({ root: { date: '12/24/2026', time: '12:03:00 AM PST', station: [{ abbr: 'EMBR', etd }] } }, t);
  assert.equal(live.trips.size, list.length); for (const [r] of list) assert.equal(live.trips.get(r.trip[0]).date, '20261223');
});

test('BART trip feed: read from bytes, first arrival ignored, a cut file refused', () => {
  const bytes = new Uint8Array(file('fixtures/bart_trips.pb')), f = parse(bytes), sys = load('bart');
  assert.equal(f.updates.length, 8); const live = tripFeed(sys, f, f.time + 5); assert.ok(live.trips.size >= 6);
  for (const r of live.trips.values()) for (const s of r.stops) assert.ok(s.k > 0 || !s.arr);
  assert.throws(() => parse(bytes.subarray(0, bytes.length - 7))); assert.throws(() => parse(new Uint8Array(0))); assert.throws(() => tripFeed(sys, f, f.time + 1000), /old/);
});

// What Caltrain's site would show if every train ran `late` seconds behind.
const board = (sys, i, t, late, name = id => id) => {
  const ids = new Map();
  for (const r of runsOn(sys, t)) for (let k = 0; k < r.D.length - 1; k++) if (r.pat.stops[k] === i) { const dep = r.base + r.prof[2 * k + 1] + late, l = ids.get(r.pat.ids[k]) || ids.set(r.pat.ids[k], []).get(r.pat.ids[k]); if (dep > t) l.push([dep, r, k]); }
  return { data: [...ids].map(([id, l]) => ({ predictions: l.sort((a, b) => a[0] - b[0]).slice(0, 3).map(([dep, r]) => ({ TripUpdate: { Trip: { TripId: name(r.trip[0]) }, Timestamp: t - 40, StopTimeUpdate: [{ StopId: id, Arrival: { Time: dep }, Departure: { Time: dep + 45 } }] } })) })) };
};
for (const [what, day, h, name, south] of [['a weekday rush, Gilroy trains included', '20261222', 17.6, undefined, true], ['the special day of Dec 24', '20261224', 17.6], ['Dec 24, numbers without the M', '20261224', 9, id => id.replace('M', '')], ['a Sunday', '20261227', 12]])
  test(`Caltrain boards see every train out with few requests: ${what}`, () => {
    const sys = load('caltrain'), b = stationBoards(sys), last = new Map(); let t = moment(day, h), asks = 0;
    for (let round = 0; round < 12; round++, t += 61) {
      const list = b.pick(t); asks += list.length; assert.ok(list.length <= 4);
      for (const i of list) { assert.ok(t - (last.get(i) ?? 0) > 290, 'never sooner than the site renews it'); last.set(i, t); b.add(i, board(sys, i, t, 180, name), t); }
      sys.live = { trips: b.trips(t) }; apply(sys); const running = out(runsOn(sys, t), t).filter(r => t < r.A[r.A.length - 1] - 400);
      if (round > 1) { const missing = running.filter(r => !r.live); assert.deepEqual(missing.map(r => r.trip[0]), [], `round ${round}`); assert.ok(running.every(r => Math.abs(r.late - 180) < 60)); }
      if (south && !round) assert.ok(running.some(r => line(sys, r.pat.route).id === 'South County'));
    }
    assert.ok(asks <= 38, `${asks} requests in 12 minutes`);
  });

test('Caltrain, recorded: boards and GPS name the same trains and agree on the place', () => {
  const { at: t, gps, boards } = json('fixtures/caltrain.json'), sys = load('caltrain'), b = stationBoards(sys);
  for (const [id, j] of Object.entries(boards)) assert.ok(b.add(sys.stations.findIndex(s => s[3] === id), j, t) > 0);
  const g = gpsFeed(sys, gps, t), trips = b.trips(t); assert.ok(g.trips.size >= 6); sys.live = { trips }; apply(sys);
  const off = out(runsOn(sys, t), t).filter(r => r.live && g.trips.has(r.trip[0])).map(r => { const v = g.trips.get(r.trip[0]); return Math.abs(where(r, v.time) - nearest(r.track, v.at)[1]); }).sort((a, b) => a - b);
  assert.ok(off.length >= 4); assert.ok(off[off.length >> 1] < 2000, `median ${off[off.length >> 1]} m`); assert.throws(() => gpsFeed(sys, gps, t + 3600), /old/);
});

test('Amtraker: right day, position used, clocks a whole hour off forgiven, stale trains ignored', () => {
  const { at: t, trains } = json('fixtures/amtraker.json'), sys = load('amtrak'), live = amtraker(sys, trains, t); sys.live = live; apply(sys);
  const byNo = no => runsOn(sys, t).find(r => r.trip[1] === no && r.live);
  for (const no of ['548', '549', '550']) { const r = byNo(no), x = trains[no][0], [off, d] = nearest(r.track, [x.lon, x.lat]); assert.ok(off < 800); assert.ok(Math.abs(where(r, Date.parse(x.lastValTS) / 1000) - d) < 1500, no); }
  assert.ok(!byNo('551'), 'not yet running: timetable');
  assert.equal(trains['5'].length, 2); assert.ok([...live.trips.values()].every(r => r.date));
  const slip = clone({ 548: trains['548'] }), x = slip['548'][0]; x.lastValTS = new Date(Date.parse(x.lastValTS) + 3 * 3600e3).toISOString();
  assert.equal(amtraker(sys, slip, t).time, Date.parse(trains['548'][0].lastValTS) / 1000);
  assert.equal(amtraker(sys, { 548: trains['548'] }, t + 1800).trips.size, 0);
});

// --- 511: made up from the timetable; the real feed has never been seen
const AGENCIES = { smart: 'SA', muni: 'SF', vta: 'SC', ferry: 'SB' }, NOISE = [{ id: 'SF:1', trip: 'SF:9_M11', route: 'SF:38R' }, { id: 'SC:2', trip: 'SC:77', route: 'SC:22' }, { id: 'AC:3', trip: 'AC:5', route: 'AC:F' }, { id: 'GG:4', trip: 'GG:6', route: 'GG:101' }];
function made(sys, t, { ids = true, prefix = true, late = 100, bearing = true } = {}) {
  const list = out(runsOn(sys, t), t).filter(r => t - late > r.D[0] + 30 && t - late < r.A[r.A.length - 1] - 30), p = prefix ? AGENCIES[sys.key] + ':' : '';
  return list.map((r, i) => { const w = along(r.track, where(r, t - late)); return { key: r.key, id: `${p}v${i}`, entity: `e${i}`, trip: ids ? p + r.trip[0] : undefined, route: p + (sys.key === 'vta' ? line(sys, r.pat.route).id.replace(' Line', '').replace('Orange', 'Ornge') : line(sys, r.pat.route).id), at: shift(w.p, 12, -9), bearing: bearing ? (Math.atan2(w.e, w.n) / RAD + 360) % 360 : undefined, time: Math.round(t - 10) }; });
}
for (const [key, h] of [['smart', 8], ['muni', 17], ['vta', 17], ['ferry', 17]]) test(`511, made up: ${key} by trip id, with and without prefixes`, () => {
  const t = moment('20261222', h);
  for (const prefix of [true, false]) {
    const sys = load(key), list = made(sys, t, { prefix }), f = parse(sift(feed(t, [...list, ...NOISE.map(n => ({ ...n, at: [-122.4, 37.77], time: t }))])));
    assert.equal(f.vehicles.length, list.length, 'buses stay behind'); assert.ok(list.length > 2);
    const live = vehicles(sys)(f, t); assert.ok(live.trips.size >= list.length * .95, `${live.trips.size} of ${list.length}`); sys.live = live; apply(sys);
    const off = runsOn(sys, t).filter(r => r.live).map(r => Math.abs(r.late - 90)).sort((a, b) => a - b); assert.ok(off[off.length >> 1] < 45, `median ${off[off.length >> 1]} s off`);
  }
});

test('511, made up: vehicles without a trip id go to the right run or to none, one each, and stay there', () => {
  for (const [key, h] of [['muni', 17], ['vta', 17], ['smart', 8]]) {
    const sys = load(key), read = vehicles(sys), t = moment('20261222', h), a = made(sys, t, { ids: false }), one = read(parse(feed(t, a)), t);
    const near = a.filter(v => { const r = runsOn(sys, t).find(r => r.key === v.key); return one.trips.has(r.trip[0]); }).length;
    assert.ok(one.trips.size <= a.length && one.trips.size > a.length * .8, `${key}: ${one.trips.size} of ${a.length}`); assert.ok(near > a.length * .7, `${key}: ${near} of ${a.length}`);
    const two = read(parse(feed(t + 65, a.map(v => { const r = runsOn(sys, t).find(r => r.key === v.key), w = along(r.track, where(r, t - 35)); return { ...v, at: w.p, bearing: undefined, time: Math.round(t + 55) }; }))), t + 65);
    assert.ok([...two.trips.keys()].filter(id => one.trips.has(id)).length > one.trips.size * .85, key);
  }
  const sys = load('muni'), t = moment('20261222', 17); assert.equal(vehicles(sys)(parse(feed(t, made(sys, t, { ids: false, bearing: false }))), t).trips.size, 0, 'no direction, no guess');
});

// --- the page's side of asking
function page(keys, get, extra = {}) {
  mock.timers.enable({ apis: ['setInterval'] }); const systems = keys.map(load), told = [], asked = []; let t = extra.t || moment('20261222', 17), hide = false;
  const feeds = liveFeeds({ systems, now: () => t, changed: s => told.push(s.key), relay: extra.relay || '', hidden: () => hide, get: async url => { asked.push([t, url]); return get(url, t); } });
  for (const k of keys) feeds.want(k, true); feeds.start();
  return { feeds, systems, told, asked, hide: v => { hide = v; }, async pass(s) { for (let i = 0; i < s; i++) { t++; mock.timers.tick(1000); await rest(); } }, end() { feeds.stop(); mock.timers.reset(); }, now: () => t };
}
const ok = body => ({ ok: true, status: 200, json: async () => body, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) });

test('where every request is refused: silent, timetable, and hardly any asking', async () => {
  const p = page(['bart', 'caltrain', 'amtrak', 'smart'], () => { throw TypeError('blocked'); }); await p.pass(3600);
  assert.deepEqual(p.told, []); assert.deepEqual(p.feeds.status('bart'), { state: 'timetable', source: null, at: null });
  assert.ok(p.asked.length < 45, `${p.asked.length} requests in an hour`); p.end();
});

test('empty, half-cut and dead feeds: last reports kept a few minutes, then the timetable, then live again', async () => {
  const { polls } = json('fixtures/bart_board.json'), t0 = polls[0].at; let mode = 'good';
  const p = page(['bart'], (url, t) => {
    if (mode === 'cut') return { ok: true, json: async () => JSON.parse('{"root":{"stat') }; if (mode === 'empty') return ok({ root: { ...stamp(t), station: '' } });
    return ok({ root: { ...polls[0].root, ...stamp(t) } });
  }, { t: t0 });
  function stamp(t) { const s = new Date((t - 8 * 3600) * 1000).toISOString(), h = +s.slice(11, 13); return { date: `${s.slice(5, 7)}/${s.slice(8, 10)}/${s.slice(0, 4)}`, time: `${h % 12 || 12}${s.slice(13, 19)} ${h < 12 ? 'AM' : 'PM'} PST` }; }
  await p.pass(3); assert.equal(p.feeds.status('bart').state, 'live'); assert.equal(p.feeds.status('bart').source, 'BART'); assert.ok(p.systems[0].days.size && runsOn(p.systems[0], t0).some(r => r.live));
  mode = 'cut'; await p.pass(120); assert.equal(p.feeds.status('bart').state, 'live'); await p.pass(200); assert.equal(p.feeds.status('bart').state, 'timetable'); assert.ok(!runsOn(p.systems[0], p.now()).some(r => r.live));
  mode = 'good'; await p.pass(900); assert.equal(p.feeds.status('bart').state, 'live');
  mode = 'empty'; await p.pass(700); assert.equal(p.feeds.status('bart').state, 'timetable', 'up but empty is not live');
  const n = p.asked.length; p.hide(true); await p.pass(300); assert.equal(p.asked.length, n, 'hidden: no asking');
  p.hide(false); p.feeds.want('bart', false); await p.pass(300); assert.equal(p.asked.length, n, 'switched off: no asking'); p.end();
});

test('with a relay: preferred, left when it fails, tried again later', async () => {
  const { gps, at: t0 } = json('fixtures/caltrain.json'); let up = true;
  const p = page(['caltrain', 'muni'], (url, t) => {
    if (url.startsWith('https://relay.test/')) {
      if (!up) return { ok: false, status: 503 };
      if (url.endsWith('/caltrain')) { const g = clone(gps); g.Header.Timestamp = t; for (const e of g.Entities) e.Vehicle.Timestamp = t; return ok(g); }
      return ok(feed(t, made(load('muni'), t)));
    }
    const sys = p.systems[0], i = sys.stations.findIndex(s => url.includes(`/stops/${s[3]}/`)); return ok(board(load('caltrain'), i, t, 60));
  }, { relay: 'https://relay.test/', t: t0 });
  await p.pass(5); assert.ok(p.asked.every(([, u]) => u.startsWith('https://relay.test/'))); assert.equal(p.feeds.status('muni').source, '511'); assert.equal(p.feeds.status('caltrain').state, 'live');
  assert.ok(runsOn(p.systems[0], t0).some(r => r.live && r.report.at));
  up = false; await p.pass(120); assert.ok(p.asked.some(([, u]) => u.includes('caltrain.com'))); assert.equal(p.feeds.status('caltrain').state, 'live'); assert.ok(runsOn(p.systems[0], p.now()).some(r => r.live && r.report.stops.length));
  await p.pass(300); assert.equal(p.feeds.status('muni').state, 'timetable');
  up = true; await p.pass(900); assert.equal(p.feeds.status('muni').state, 'live'); assert.ok(runsOn(p.systems[0], p.now()).some(r => r.live && r.report.at)); p.end();
});

// --- the relay
function cloud(answer) {
  const kept = new Map(), store = new Map(), calls = [], logs = []; let clock = 1.8e12;
  mock.method(Date, 'now', () => clock); for (const m of ['log', 'error', 'warn']) mock.method(console, m, (...a) => logs.push(a.join(' ')));
  globalThis.caches = { default: { async match(r) { const k = kept.get(r.url); return k && k.until > clock ? new Response(k.body, { headers: k.headers }) : undefined; }, async put(r, res) { kept.set(r.url, { body: await res.arrayBuffer(), headers: [...res.headers], until: clock + 1000 * /max-age=(\d+)/.exec(res.headers.get('Cache-Control'))[1] }); } } };
  mock.method(globalThis, 'fetch', async (url, o) => { calls.push(String(url)); return answer(String(url), o); });
  const storage = { get: async k => structuredClone(store.get(k)), put: async (k, v) => { store.set(k, structuredClone(v)); } }, env = { KEY_511: 'sesame-key' }; let gate = new Gate({ storage }, env); env.GATE = { idFromName: n => n, get: () => gate };
  const ask = async (path, method = 'GET') => { const work = []; const r = await relay.fetch(new Request('https://relay.test' + path, { method }), env, { waitUntil: p => work.push(p) }); await Promise.all(work); return r; };
  return { ask, calls, logs, env, later: s => { clock += s * 1000; }, now: () => clock / 1000, forget: () => { gate = new Gate({ storage }, env); }, end: () => { mock.restoreAll(); delete globalThis.caches; } };
}
const told = async r => (await r.text()) + JSON.stringify([...r.headers]) + r.status;

test('relay: only its paths, only GET, shared answers, the open feeds passed on', async () => {
  const c = cloud(async url => new Response(url.includes('bart') ? new Uint8Array([1, 2, 3]) : '{"Header":{}}')); 
  assert.equal((await c.ask('/')).status, 404); assert.equal((await c.ask('/toString')).status, 404); assert.equal((await c.ask('/bart', 'POST')).status, 405); assert.equal(c.calls.length, 0);
  const r = await c.ask('/bart?x=1'); assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [1, 2, 3]); assert.equal(r.headers.get('Access-Control-Allow-Origin'), '*');
  await c.ask('/bart?x=2'); assert.equal(c.calls.length, 1); assert.equal(await (await c.ask('/caltrain')).text(), '{"Header":{}}'); c.end();
});

test('relay: 511 asked under 60 times an hour however it goes, and the key stays inside', async () => {
  const muni = load('muni'); let mode = 'good', c;
  c = cloud(async url => { if (mode === 'throw') throw Error('failed: ' + url); if (mode === 'refuse') return new Response('bad key sesame-key', { status: 401 }); if (mode === 'page') return new Response('<html>sesame-key</html>'); const t = Math.round(c.now()); return new Response(feed(t, NOISE.concat({ id: 'SF:7', trip: 'SF:x_M11', route: 'SF:N' }).map(n => ({ ...n, at: [-122.4, 37.77], time: t })))); });
  const words = []; for (let i = 0; i < 720; i++) { const r = await c.ask('/rest'); if (i === 0) { const f = parse(new Uint8Array(await r.arrayBuffer())); assert.deepEqual(f.vehicles.map(v => v.route), ['N']); } c.later(5); if (i % 50 === 0) c.forget(); }
  assert.ok(c.calls.length <= 56 && c.calls.length > 40, `${c.calls.length} in an hour`); assert.ok(muni);
  for (mode of ['throw', 'refuse', 'page']) { const n = c.calls.length; for (let i = 0; i < 360; i++) { const r = await c.ask('/rest'); if (i > 60) assert.equal(r.status, 503); words.push(await told(r)); c.later(10); } assert.ok(c.calls.length - n < 12, `${mode}: ${c.calls.length - n}`); }
  mode = 'good'; c.later(900); assert.equal((await c.ask('/rest')).status, 200);
  assert.ok(![...words, ...c.logs].join().includes('sesame')); assert.equal(c.logs.length, 0);
  delete c.env.KEY_511; c.later(5000); const n = c.calls.length; assert.equal((await c.ask('/rest')).status, 503); assert.equal(c.calls.length, n, 'no key, no asking'); c.end();
});

test('relay: sorting the whole region takes a few milliseconds', () => {
  const t = 1.79e9, many = Array.from({ length: 3000 }, (_, i) => ({ id: `AC:${i}`, trip: `AC:${i}020`, route: i % 20 ? 'AC:51A' : 'SF:N', at: [-122.2, 37.8], bearing: 10, time: t })), b = feed(t, many); let best = 1e9, n;
  for (let i = 0; i < 12; i++) { const s = performance.now(); n = sift(b).length; best = Math.min(best, performance.now() - s); }
  assert.ok(n < b.length / 10); assert.ok(best < 10, `${best.toFixed(1)} ms`); assert.throws(() => sift(b.subarray(0, 5000)));
});

// --- alerts
test('alerts: recorded ones become plain words with stations', () => {
  const f = json('fixtures/alerts.json'), bart = load('bart'), ct = load('caltrain');
  const [d] = bartAlerts(f.bsa, bart); assert.equal(d.kind, 'delay'); assert.deepEqual(d.stations, ['MLBR', 'SFIA', 'DALY']); assert.ok(d.from > 1.79e9);
  assert.deepEqual(bartAlerts(f.elev, bart).map(a => [a.kind, a.title, a.stations[0]]), [['elevator', 'Elevator out at Fruitvale', 'FTVL'], ['elevator', 'Elevator out at Lake Merritt', 'LAKE'], ['elevator', 'Elevator out at MacArthur', 'MCAR']]);
  const c = caltrainAlerts(f.caltrain, ct, 1798085982); assert.ok(c.some(a => a.kind === 'elevator' && a.stations[0] === 'san_mateo')); assert.ok(c.every(a => a.title && !/[<>]|&amp;/.test(a.title + a.text)));
});
test('alerts: markup, boilerplate and "no delays" dropped; directions are not places', () => {
  const bart = load('bart'), say = text => bartAlerts({ root: { bsa: [{ '@id': '1', type: 'DELAY', description: { '#cdata-section': text } }] } }, bart);
  assert.deepEqual(say('No delays reported.'), []);
  const [a] = say('There is a 10-minute delay at <b>North Berkeley</b> in the Richmond direction due to a &amp;quot;door&amp;quot; problem. See BART.gov/alerts for more.<script>x()</script>');
  assert.equal(a.title, 'There is a 10-minute delay at North Berkeley in the Richmond direction'); assert.match(a.text, /"door" problem\.$/); assert.deepEqual(a.stations, ['NBRK']);
  assert.deepEqual(stationsIn('between Dublin/Pleasanton and 12th St. Oakland', bart), ['DUBL', '12TH']); assert.equal(clean('a &#8211; b &#x26; c'), 'a – b & c');
});
test('alerts: fetched quietly, ordered by weight, silent when blocked', async () => {
  mock.timers.enable({ apis: ['setInterval'] }); const f = json('fixtures/alerts.json'), systems = [load('bart'), load('caltrain')]; let t = 1798085982, block = false, told = 0;
  const a = serviceAlerts({ systems, now: () => t, hidden: () => false, changed: () => told++, get: async url => { if (block) throw TypeError('blocked'); return ok(url.includes('elev') ? f.elev : url.includes('bsa') ? f.bsa : f.caltrain); } });
  a.start(); await rest(); await rest(); const kinds = a.list().map(x => x.kind); assert.equal(kinds[0], 'delay'); assert.equal(kinds.at(-1), 'notice'); assert.ok(told >= 1);
  block = true; const n = told; for (let i = 0; i < 1000; i++) { t += 5; mock.timers.tick(5000); await rest(); } assert.equal(a.list().length, 0, 'forgotten after an hour'); assert.equal(told, n + 1); a.stop(); mock.timers.reset();
});
