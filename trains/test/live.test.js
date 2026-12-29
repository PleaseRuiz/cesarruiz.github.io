// Live reports and alerts, against short pieces of recorded feeds (the evening of Dec 23, 2026) and made-up ones. No network.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runsOn, out, apply, where, over } from '../lib/engine.js';
import { frozen } from './frozen.js';
import { line } from '../lib/look.js';
import { at as along, shift, nearest, RAD } from '../lib/geo.js';
import { serviceDay, dayOf } from '../lib/time.js';
import { bartBoard, parse, tripFeed, amtraker, vehicles, liveFeeds, site } from '../lib/live.js';
import { RELAY } from '../settings.js';
import { stamped } from '../lib/clock.js';
import { bartAlerts, clean, serviceAlerts, stationsIn } from '../lib/alerts.js';
import relay, { Gate, sift } from '../relay/worker.js';

const file = f => readFileSync(new URL(f, import.meta.url)), json = f => JSON.parse(file(f));
const load = frozen;
const rest = () => new Promise(setImmediate), clone = o => structuredClone(o);
const moment = (ymd, h) => dayOf(ymd).zero + h * 3600;

// --- a small protobuf writer, for made-up feeds
const varint = n => { const o = []; do { o.push(n % 128 + (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return o; };
const put = (f, x) => typeof x === 'number' ? [...varint(f * 8), ...varint(x)] : x instanceof Float32Array ? [...varint(f * 8 + 5), ...new Uint8Array(x.buffer)] : (x = typeof x === 'string' ? [...new TextEncoder().encode(x)] : x, [...varint(f * 8 + 2), ...varint(x.length), ...x]);
const msg = o => Object.entries(o).flatMap(([f, x]) => x === undefined ? [] : put(+f, x)), float = x => new Float32Array([x]);
const vehicle = v => put(2, msg({ 1: v.entity || v.id, 4: msg({ 1: msg({ 1: v.trip, 5: v.route }), 2: msg({ 1: float(v.at[1]), 2: float(v.at[0]), 3: v.bearing === undefined ? undefined : float(v.bearing) }), 5: v.time, 8: msg({ 1: v.id }) }) }));
const feed = (time, list) => new Uint8Array([...put(1, msg({ 1: '2.0', 3: time })), ...list.flatMap(vehicle)]);
const tripUpdates = (time, runs) => new Uint8Array([...put(1, msg({ 1: '2.0', 3: time })), ...runs.flatMap(r => put(2, [...put(1, r.key), ...put(3, [...put(1, put(1, r.trip[0])), ...r.pat.ids.flatMap((id, k) => put(2, msg({ 2: msg({ 2: r.A[k] + 90 }), 3: msg({ 2: r.D[k] + 90 }), 4: id })))])]))]);
// The clock BART prints on its board.
const stamp = t => { const s = new Date((t - 8 * 3600) * 1000).toISOString(), h = +s.slice(11, 13); return { date: `${s.slice(5, 7)}/${s.slice(8, 10)}/${s.slice(0, 4)}`, time: `${h % 12 || 12}${s.slice(13, 19)} ${h < 12 ? 'AM' : 'PM'} PST` }; };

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

test('Amtraker: right day, position used, clocks a whole hour off forgiven, stale trains ignored', () => {
  const { at: t, trains } = json('fixtures/amtraker.json'), sys = load('amtrak'), live = amtraker(sys, trains, t); sys.live = live; apply(sys);
  const byNo = no => runsOn(sys, t).find(r => r.trip[1] === no && r.live);
  for (const no of ['548', '549', '550']) { const r = byNo(no), x = trains[no][0], [off, d] = nearest(r.track, [x.lon, x.lat]); assert.ok(off < 800); assert.ok(Math.abs(where(r, Date.parse(x.lastValTS) / 1000) - d) < (x.velocity > 2 ? 30 : 300), no); }
  assert.ok(!byNo('551'), 'not yet running: timetable');
  assert.equal(trains['5'].length, 2); assert.ok([...live.trips.values()].every(r => r.date));
  const slip = clone({ 548: trains['548'] }), x = slip['548'][0]; x.lastValTS = new Date(Date.parse(x.lastValTS) + 3 * 3600e3).toISOString();
  assert.equal(amtraker(sys, slip, t).time, Date.parse(trains['548'][0].lastValTS) / 1000);
  assert.equal(amtraker(sys, { 548: trains['548'] }, t + 1800).trips.size, 0);
});

test('Amtraker: between two reports a train goes on at the speed it had, one that stands waits for the next, and the page asks just after each renewal', () => {
  const { at: t, trains } = json('fixtures/amtraker.json'), sys = load('amtrak'), was = new Map(), byNo = no => runsOn(sys, t).find(r => r.trip[1] === no && r.live);
  const tell = (list, now) => { sys.live = amtraker(sys, list, now, was); apply(sys); return sys.live; }, first = tell(trains, t), seen = Date.parse(trains['548'][0].lastValTS) / 1000;
  const r = byNo('548'), mps = trains['548'][0].velocity * .447, next = r.pat.d.find(d => d > where(r, seen)) - where(r, seen), far = where(r, seen + 60) - where(r, seen);
  assert.ok(next > 60 * mps && Math.abs(far - 60 * mps) < 40, `${Math.round(far)} m in a minute at ${Math.round(mps)} m/s`);
  for (const run of runsOn(sys, t)) if (run.live) { let d = where(run, t - 600); for (let s = t - 590; s < t + 1800; s += 10) { const e = where(run, s); assert.ok(e >= d - .01 && e - d < 560, `${run.trip[1]}: never back, never faster than 56 m/s`); d = e; } }
  const made = Date.parse(trains['548'][0].updatedAt) / 1000; assert.ok(first.ask >= t + 120 && first.ask < t + 300); assert.ok(Math.abs((first.ask - made) % 180 - 60) < 1, 'a minute after the next renewal');
  // Richmond: the train stands there in this report and in the next one, three minutes later.
  const stands = byNo('549'), there = where(stands, seen), later = clone(trains); for (const l of Object.values(later)) for (const x of l) if (x.updatedAt) for (const f of ['lastValTS', 'updatedAt']) x[f] = new Date(Date.parse(x[f]) + 180e3).toISOString();
  assert.ok(where(stands, seen + 180) > there + 200, 'most trains have left by then'); tell(later, t + 180); const again = byNo('549');
  for (const s of [180, 240, 330]) assert.ok(Math.abs(where(again, seen + s) - there) < 60, `still there after ${s} s`);
  assert.ok(where(again, seen + 900) > there + 1000, 'not for ever');
});

test('Amtraker: a train that stands or crawls never shoots to its next stop, rests while it is seen standing, and once it is there it is gone', () => {
  const { at: t, trains } = json('fixtures/amtraker.json'), sys = load('amtrak'), iso = s => new Date(s * 1000).toISOString(), byNo = no => runsOn(sys, t).find(r => r.trip[1] === no && r.live);
  const tell = (list, now, was) => { sys.live = amtraker(sys, list, now, was); apply(sys); }; tell(trains, t, new Map()); const seen = Date.parse(trains['548'][0].lastValTS) / 1000, { track, pat } = byNo('548'), next = pat.d.findIndex(d => d > where(byNo('548'), seen));
  const say = (no, d, mph, time, more = {}) => { const x = clone(trains[no][0]), p = along(byNo(no)?.track || track, d).p; return { [no]: [{ ...x, lon: p[0], lat: p[1], velocity: mph, lastValTS: iso(time), updatedAt: iso(time + 20), ...more }] }; };
  for (const left of [900, 2500, 4000, 6000, 9000]) for (const mph of [0, 2, 8, 20, 45, 79]) {
    if (pat.d[next] - left < pat.d[next - 1] + 200) continue; tell(say('548', pat.d[next] - left, mph, seen), t, new Map()); const r = byNo('548'); let d = where(r, seen);
    for (let s = seen + 1; s < seen + 3000; s++) { const e = where(r, s); assert.ok(e >= d - .01 && e - d < 52, `${left} m short at ${mph} mph: ${Math.round((e - d) * 2.237)} mph after ${Math.round(s - seen)} s`); d = e; }
  }
  for (const d of [pat.d[next], pat.d[next] - 4000]) { // at a platform and out on the line: seen there twice, it does not move before the page has asked again
    const was = new Map(); tell(say('548', d, 0, seen), t, was); tell(say('548', d, 0, seen + 180), t + 180, was); const r = byNo('548'); for (let s = t + 180; s < t + 480; s += 5) assert.ok(Math.abs(where(r, s) - d) < 1, `${Math.round(s - t - 180)} s after the second answer`);
  }
  // Ended on the way, with nothing said of the stops after that, however far ahead they are: over, and the card names the stop where it ended.
  { const k = Math.max(2, next - 1), cut = trains['548'][0].stations.filter(s => sys.stations.some(x => x[3] === s.code)), last = sys.stations[pat.stops[k]][3], upto = cut.findIndex(s => s.code === last), list = cut.map((s, i) => i <= upto ? { ...s, status: 'Departed' } : { ...s, arr: null, dep: null });
    tell(say('548', pat.d[k], 0, seen + 60, { trainState: 'Completed', stations: list }), t + 240, new Map()); const r = byNo('548'); assert.ok(upto > 0 && r, 'the case is as it should be'); assert.ok(over(r) < t + 200 && !out(runsOn(sys, t + 240), t + 240).includes(r)); assert.equal(r.report.end, k); }
  // Oakland: it ends some hundred metres before the timetable's point. Reported as finished it stays away, however often that is said.
  const was = new Map(), end = track.len - 500, all = trains['548'][0].stations.map(s => ({ ...s, status: 'Departed' })); for (const k of [0, 180, 360]) { tell(say('548', end, 0, seen + 1500 + k, { trainState: 'Completed', stations: all }), t + 1500 + k, was); const r = byNo('548'); assert.ok(!out(runsOn(sys, t), t + 1560 + k).includes(r), 'arrived once'); }
});

test('Amtraker: a train from far away that stands at its first stop here is on the map', () => {
  const { at: t, trains } = json('fixtures/amtraker.json'), sys = load('amtrak'), iso = s => new Date(s * 1000).toISOString(); sys.live = amtraker(sys, trains, t); apply(sys); const r = runsOn(sys, t).find(r => r.trip[1] === '717' && r.live), T = r.base + r.prof[1] + 300, x = clone(trains['717'][0]), [lon, lat] = r.track.line[0];
  const say = (time, trainState) => ({ 717: [{ ...x, trainState, lon, lat, velocity: 0, lastValTS: iso(time), updatedAt: iso(time + 20), stations: x.stations.map(s => ({ ...s, status: 'Enroute', arr: iso(Date.parse(s.schArr || s.schDep) / 1000 + 600), dep: iso(Date.parse(s.schDep || s.schArr) / 1000 + 600) })) }] });
  for (const [state, seen] of [['Active', true], ['Predeparture', false]]) { // one that has not set out at all yet waits out of sight
    const was = new Map(); for (const k of [0, 180]) { sys.live = amtraker(sys, say(T + k, state), T + k + 60, was); apply(sys); }
    assert.ok(r.live && r.D[0] > T + 400, 'it stands until the next answer'); for (const s of [241, 300, 340]) { assert.equal(out(runsOn(sys, t), T + s).includes(r), seen, state); assert.equal(where(r, T + s), r.pat.d[0]); }
  }
});

// --- 511: made up from the timetable; the real feed has never been seen
const AGENCIES = { caltrain: 'CT', smart: 'SA', muni: 'SF', vta: 'SC', ferry: 'SB' }, NOISE = [{ id: 'SF:1', trip: 'SF:9_M11', route: 'SF:38R' }, { id: 'SC:2', trip: 'SC:77', route: 'SC:22' }, { id: 'AC:3', trip: 'AC:5', route: 'AC:F' }, { id: 'GG:4', trip: 'GG:6', route: 'GG:101' }];
function made(sys, t, { ids = true, prefix = true, late = 100, bearing = true } = {}) {
  const list = out(runsOn(sys, t), t).filter(r => t - late > r.D[0] + 30 && t - late < r.A[r.A.length - 1] - 30), p = prefix ? AGENCIES[sys.key] + ':' : '';
  return list.map((r, i) => { const w = along(r.track, where(r, t - late)); return { key: r.key, id: `${p}v${i}`, entity: `e${i}`, trip: ids ? p + r.trip[0] : undefined, route: p + (sys.key === 'caltrain' ? sys.routes[r.pat.route][0] : sys.key === 'vta' ? line(sys, r.pat.route).id.replace(' Line', '').replace('Orange', 'Ornge') : line(sys, r.pat.route).id), at: shift(w.p, 12, -9), bearing: bearing ? (Math.atan2(w.e, w.n) / RAD + 360) % 360 : undefined, time: Math.round(t - 10) }; });
}
for (const [key, h] of [['caltrain', 17.6], ['smart', 8], ['muni', 17], ['vta', 17], ['ferry', 17]]) test(`511, made up: ${key} by trip id, with and without prefixes`, () => {
  const t = moment('20261222', h);
  for (const prefix of [true, false]) {
    const sys = load(key), list = made(sys, t, { prefix }), f = parse(sift(feed(t, [...list, ...NOISE.map(n => ({ ...n, at: [-122.4, 37.77], time: t }))])));
    assert.equal(f.vehicles.length, list.length, 'buses stay behind'); assert.ok(list.length > 2);
    const live = vehicles(sys)(f, t); assert.ok(live.trips.size >= list.length * .95, `${live.trips.size} of ${list.length}`); sys.live = live; apply(sys);
    const off = runsOn(sys, t).filter(r => r.live).map(r => Math.abs(r.late - 90)).sort((a, b) => a - b); assert.ok(off[off.length >> 1] < 45, `median ${off[off.length >> 1]} s off`);
  }
});

test('511, made up: at a dock, and where a boat passes the same water out and back, nobody is called late', () => {
  for (const key of ['ferry', 'caltrain']) for (const out_ of [0, 1]) {
    const sys = load(key); let n = 0;
    for (let h = 6; h < 24; h += .25) {
      const t = moment('20261229', h), list = made(sys, t, { late: 10 }).map((v, i) => ({ ...v, at: shift(v.at, out_ * (i % 2 ? 80 : -80), out_ * (i % 3 - 1) * 60) })); if (!list.length) continue;
      sys.live = vehicles(sys)(parse(feed(t, list)), t); apply(sys);
      for (const v of list) { const r = runsOn(sys, t).find(r => r.key === v.key); n++; assert.ok(r.live && Math.abs(r.late) < (out_ ? 300 : 120), `${v.key} at ${h}: ${r.late} s late`); }
    }
    assert.ok(n > 200, `${n}`);
  }
  const sys = load('caltrain'), read = vehicles(sys), t0 = moment('20261229', 17), r = out(runsOn(sys, t0), t0)[0], done = r.A[r.A.length - 1], end = along(r.track, r.pat.d[r.pat.d.length - 1]); let late;
  for (const wait of [60, 126, 600]) { // a train that stays at its last station after the trip
    const t = done + wait; sys.live = read(parse(feed(t, [{ id: 'CT:v', trip: 'CT:' + r.trip[0], route: 'CT:Local', at: end.p, bearing: undefined, time: t }])), t); apply(sys); late ??= r.late; assert.ok(r.live && r.late === late && late <= 60);
  }
});

test('511, made up: vehicles without a trip id go to the right run or to none, one each, and stay there', () => {
  for (const [key, h] of [['caltrain', 17.6], ['muni', 17], ['vta', 17], ['smart', 8]]) {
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
  const feeds = liveFeeds({ systems, now: () => t, told: extra.told, changed: s => told.push(s.key), relay: extra.relay || '', hidden: () => hide, get: async url => { asked.push([t, url]); return get(url, t); } });
  for (const k of keys) feeds.want(k, true); feeds.start();
  return { feeds, systems, told, asked, hide: v => { hide = v; }, async pass(s) { for (let i = 0; i < s; i++) { t++; mock.timers.tick(1000); await rest(); } }, end() { feeds.stop(); mock.timers.reset(); }, now: () => t, shift: s => { t += s; } };
}
const ok = body => ({ ok: true, status: 200, json: async () => body, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) });

test('where every request is refused: silent, timetable, and hardly any asking', async () => {
  const p = page(['bart', 'caltrain', 'amtrak', 'smart'], () => { throw TypeError('blocked'); }); await p.pass(3600);
  assert.deepEqual(p.told, []); assert.deepEqual(p.feeds.status('bart'), { state: 'timetable', source: null, at: null });
  assert.ok(p.asked.length < 45, `${p.asked.length} requests in an hour`); assert.deepEqual(p.asked.filter(([, u]) => !/^https:\/\/(api\.bart\.gov|api-v3\.amtraker\.com)\//.test(u)), [], 'without a relay only the two open feeds are asked'); p.end();
});

test('empty, half-cut and dead feeds: last reports kept a few minutes, then the timetable, then live again', async () => {
  const { polls } = json('fixtures/bart_board.json'), t0 = polls[0].at; let mode = 'good';
  const p = page(['bart'], (url, t) => {
    if (mode === 'cut') return { ok: true, json: async () => JSON.parse('{"root":{"stat') }; if (mode === 'empty') return ok({ root: { ...stamp(t), station: '' } });
    return ok({ root: { ...polls[0].root, ...stamp(t) } });
  }, { t: t0 });
  await p.pass(3); assert.equal(p.feeds.status('bart').state, 'live'); assert.equal(p.feeds.status('bart').source, 'BART'); assert.ok(p.systems[0].days.size && runsOn(p.systems[0], t0).some(r => r.live));
  mode = 'cut'; await p.pass(120); assert.equal(p.feeds.status('bart').state, 'live'); await p.pass(200); assert.equal(p.feeds.status('bart').state, 'timetable'); assert.ok(!runsOn(p.systems[0], p.now()).some(r => r.live));
  mode = 'good'; await p.pass(900); assert.equal(p.feeds.status('bart').state, 'live');
  mode = 'empty'; await p.pass(700); assert.equal(p.feeds.status('bart').state, 'timetable', 'up but empty is not live');
  const n = p.asked.length; p.hide(true); await p.pass(300); assert.equal(p.asked.length, n, 'hidden: no asking');
  p.hide(false); p.feeds.want('bart', false); await p.pass(300); assert.equal(p.asked.length, n, 'switched off: no asking'); p.end();
});

test('with a relay: preferred, left when it fails, tried again later', async () => {
  const { polls } = json('fixtures/bart_board.json'), t0 = polls[0].at; let up = true;
  const p = page(['bart', 'muni', 'caltrain'], (url, t) => {
    if (!url.startsWith('https://relay.test/')) return ok({ root: { ...polls[0].root, ...stamp(t) } });
    if (!up) return { ok: false, status: 503 };
    if (url.endsWith('/bart')) { const sys = load('bart'); return ok(tripUpdates(t, out(runsOn(sys, t), t))); }
    return ok(feed(t, ['muni', 'caltrain'].flatMap(k => made(load(k), t))));
  }, { relay: 'https://relay.test/', t: t0 });
  const [bart, muni, caltrain] = p.systems, state = k => p.feeds.status(k).state, running = s => out(runsOn(s, p.now()), p.now());
  await p.pass(5); assert.ok(p.asked.every(([, u]) => u.startsWith('https://relay.test/'))); assert.equal(p.feeds.status('muni').source, '511'); assert.equal(p.feeds.status('caltrain').source, '511');
  assert.ok(running(caltrain).filter(r => r.live && r.report.late !== undefined).length > 5); assert.ok(running(bart).filter(r => r.live).every(r => Math.abs(r.late - 90) < 5));
  up = false; await p.pass(120); assert.ok(p.asked.some(([, u]) => u.includes('api.bart.gov'))); assert.equal(state('bart'), 'live'); assert.ok(running(bart).some(r => r.live));
  await p.pass(300); assert.equal(state('muni'), 'timetable'); assert.equal(state('caltrain'), 'timetable'); assert.ok(!running(muni).some(r => r.live));
  up = true; await p.pass(900); assert.equal(state('muni'), 'live'); assert.equal(state('caltrain'), 'live'); assert.ok(running(muni).some(r => r.live && r.report.late !== undefined)); p.end();
});

// --- the relay
let era = 1.8e12; // each test starts a day later, because the relay remembers answers
function cloud(answer) {
  const store = new Map(), calls = [], logs = []; let clock = era += 864e5;
  mock.method(Date, 'now', () => clock); for (const m of ['log', 'error', 'warn']) mock.method(console, m, (...a) => logs.push(a.join(' ')));
  mock.method(globalThis, 'fetch', async (url, o) => { calls.push(String(url)); return answer(String(url), o); });
  const storage = { get: async k => structuredClone(store.get(k)), put: async (k, v) => { store.set(k, structuredClone(v)); } }, env = { KEY_511: 'sesame-key' }; let gate = new Gate({ storage }, env); env.GATE = { idFromName: n => n, get: () => ({ fetch: url => gate.fetch(new Request(url)) }) };
  const ask = (path, method = 'GET', from) => relay.fetch(new Request('https://relay.test' + path, { method, headers: from ? { Origin: from } : {} }), env);
  return { ask, city: path => env.GATE.get().fetch('https://gate.test' + path), calls, logs, env, later: s => { clock += s * 1000; }, now: () => clock / 1000, forget: () => { gate = new Gate({ storage }, env); }, end: () => mock.restoreAll() };
}
const told = async r => (await r.text()) + JSON.stringify([...r.headers]) + r.status;

test('relay: only its paths, only GET, shared answers, the open feed passed on', async () => {
  const c = cloud(async () => new Response(new Uint8Array([1, 2, 3])));
  assert.equal((await c.ask('/toString')).status, 404); assert.equal((await c.ask('/caltrain')).status, 404); assert.equal((await c.ask('/bart', 'POST')).status, 405); assert.equal(c.calls.length, 0);
  const r = await c.ask('/bart?x=1'); assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [1, 2, 3]); assert.equal(r.headers.get('Access-Control-Allow-Origin'), 'https://cesarruiz.com');
  for (const [from, may] of [['https://cesarruiz.com', true], ['http://localhost:8000', true], ['https://cesarruiz.com.example.org', false], ['https://example.org', false], ['null', false]]) assert.equal((await c.ask('/bart', 'GET', from)).headers.get('Access-Control-Allow-Origin') === from, may, from);
  await c.ask('/bart?x=2'); assert.equal(c.calls.length, 1);
  for (let i = 0; i < 600; i++) { await Promise.all([c.ask('/bart'), c.city('/bart'), c.city('/bart')]); c.later(1); } // ten minutes of visitors from several cities
  assert.ok(c.calls.length <= 41 && c.calls.length > 30, `${c.calls.length} in ten minutes`); assert.ok(c.calls.every(u => u === 'https://api.bart.gov/gtfsrt/tripupdate.aspx')); c.end();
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

test('relay: its own page says in plain words what works, and a corrected key is tried at once', async () => {
  let c; c = cloud(async url => { if (url.includes('bart')) return new Response(new Uint8Array([1])); if (!url.endsWith('=sesame-key')) return new Response('sesame no', { status: 401 }); return new Response(feed(Math.round(c.now()), [])); });
  const page = async () => { c.later(6); const r = await c.ask('/'); assert.equal(r.status, 200); assert.match(r.headers.get('Content-Type'), /^text\/plain/); const s = await r.text(); assert.ok(!/sesame|open/.test(s), s); return s; };
  c.env.KEY_511 = ''; let s = await page(); assert.match(s, /BART: works\. Last heard 0 seconds ago\./); assert.match(s, /511\.org: no key yet/);
  c.env.KEY_511 = 'open sesame'; s = await page(); assert.match(s, /511\.org: does not work\. It refuses the key\..* Next try in 3 min\./);
  for (let i = 0; i < 200; i++) await page(); const n = c.calls.filter(u => u.includes('511')).length; assert.ok(n < 7, `${n} requests in twenty minutes`); // looking at it does not ask more often
  c.env.KEY_511 = ' sesame-key\n'; c.later(60); s = await page(); assert.match(s, /511\.org: works\. Last heard 0 seconds ago/); assert.equal(c.calls.at(-1).split('api_key=')[1], 'sesame-key');
  c.env.KEY_511 = 'open sesame'; s = await page(); assert.match(s, /511\.org: does not work\. It refuses the key/); c.env.KEY_511 = 'sesame-key'; s = await page(); assert.match(s, /511\.org: works\. Last heard 0 seconds ago/, 'a key corrected within seconds is tried, not believed'); c.end();
  c = cloud(async url => url.includes('bart') ? new Response('no', { status: 403 }) : new Response(feed(Math.round(c.now()), []))); s = await page(); assert.match(s, /BART: does not work\. It answers with error 403/); c.end();
});

test('the relay is found however its address was typed', () => {
  for (const s of ['https://a.b.workers.dev', 'a.b.workers.dev', ' http://a.b.workers.dev/rest ', 'https://a.b.workers.dev//']) assert.equal(site(s), 'https://a.b.workers.dev');
  assert.equal(site('http://localhost:8787/'), 'http://localhost:8787'); for (const s of ['', '  ', 'to be done', 'https://']) assert.equal(site(s), '');
  assert.ok(!RELAY.trim() || /^https:\/\/[\w-]+(\.[\w-]+)+$/.test(site(RELAY)) && !/(cloudflare|github)\.com$/.test(site(RELAY)), `RELAY in settings.js is "${RELAY}". It should be the address of your relay, like https://bay-trains.yourname.workers.dev`);
});

test('relay: sorting the whole region takes a few milliseconds', () => {
  const t = 1.79e9, many = Array.from({ length: 3000 }, (_, i) => ({ id: `AC:${i}`, trip: `AC:${i}020`, route: i % 20 ? 'AC:51A' : 'SF:N', at: [-122.2, 37.8], bearing: 10, time: t })), b = feed(t, many); let best = 1e9, n;
  for (let i = 0; i < 12; i++) { const s = performance.now(); n = sift(b).length; best = Math.min(best, performance.now() - s); }
  assert.ok(n < b.length / 10); assert.ok(best < 10, `${best.toFixed(1)} ms`); assert.throws(() => sift(b.subarray(0, 5000)));
});

// --- alerts
test('alerts: recorded ones become plain words with stations', () => {
  const f = json('fixtures/alerts.json'), bart = load('bart');
  const [d] = bartAlerts(f.bsa, bart); assert.equal(d.kind, 'delay'); assert.deepEqual(d.stations, ['MLBR', 'SFIA', 'DALY']); assert.ok(d.from > 1.79e9);
  assert.deepEqual(bartAlerts(f.elev, bart).map(a => [a.kind, a.title, a.stations[0]]), [['elevator', 'Elevator out at Fruitvale', 'FTVL'], ['elevator', 'Elevator out at Lake Merritt', 'LAKE'], ['elevator', 'Elevator out at MacArthur', 'MCAR']]);
});
test('alerts: markup, boilerplate and "no delays" dropped; directions are not places', () => {
  const bart = load('bart'), say = text => bartAlerts({ root: { bsa: [{ '@id': '1', type: 'DELAY', description: { '#cdata-section': text } }] } }, bart);
  assert.deepEqual(say('No delays reported.'), []);
  const [a] = say('There is a 10-minute delay at <b>North Berkeley</b> in the Richmond direction due to a &amp;quot;door&amp;quot; problem. See BART.gov/alerts for more.<script>x()</script>');
  assert.equal(a.title, 'There is a 10-minute delay at North Berkeley in the Richmond direction'); assert.match(a.text, /"door" problem\.$/); assert.deepEqual(a.stations, ['NBRK']);
  assert.deepEqual(stationsIn('between Dublin/Pleasanton and 12th St. Oakland', bart), ['DUBL', '12TH']); assert.equal(clean('a &#8211; b &#x26; c'), 'a – b & c');
});
test('alerts: fetched quietly, ordered by weight, silent when blocked', async () => {
  mock.timers.enable({ apis: ['setInterval'] }); const f = json('fixtures/alerts.json'), systems = [load('bart')]; let t = 1798085982, block = false, told = 0;
  const a = serviceAlerts({ systems, now: () => t, hidden: () => false, changed: () => told++, get: async url => { if (block) throw TypeError('blocked'); return ok(url.includes('elev') ? f.elev : f.bsa); } });
  a.start(); await rest(); await rest(); const kinds = a.list().map(x => x.kind); assert.deepEqual(kinds, ['delay', 'elevator', 'elevator', 'elevator']); assert.ok(told >= 1);
  block = true; const n = told; for (let i = 0; i < 1000; i++) { t += 5; mock.timers.tick(5000); await rest(); } assert.equal(a.list().length, 0, 'forgotten after an hour'); assert.equal(told, n + 1); a.stop(); mock.timers.reset();
});

test('a clock that is ten minutes wrong is put right by what BART says, and every feed is asked again at once', async () => {
  const { polls } = json('fixtures/bart_board.json'), t0 = polls[0].at;
  for (const wrong of [-600, 600]) {
    let heard = null; const p = page(['bart'], (url, t) => ok({ root: { ...polls[0].root, ...stamp(t - (heard ? 0 : wrong)) } }), { t: t0 + wrong, told: async at => { if (Math.abs(at - p.now()) > 90) { heard = at; await rest(); p.shift(at - p.now()); } } });
    await p.pass(4); assert.ok(Math.abs(heard - t0) < 3); assert.equal(p.feeds.status('bart').state, 'live', `${wrong} s`);
    const n = p.asked.length; await p.pass(62); assert.ok(p.asked.length >= n + 1 && p.asked.length <= n + 3, `${wrong} s: ${p.asked.length - n} more requests in a minute`); p.end();
  }
  assert.deepEqual(stamped(new Headers({ date: 'Mon, 28 Dec 2026 20:00:00 GMT', age: '90' })), [1798488000, 1798488090]); assert.equal(stamped(new Headers()), null);
});

test('one train that has gone silent goes back to its timetable while the others stay live', async () => {
  const { at: t, trains } = json('fixtures/amtraker.json'), body = clone(trains); body['549'][0].lastValTS = new Date((t - 780) * 1000).toISOString(); for (const no of ['548', '550']) body[no][0].lastValTS = new Date((t - 30) * 1000).toISOString();
  let up = true; const p = page(['amtrak'], () => { if (!up) throw TypeError('down'); return ok(body); }, { t }), live = no => runsOn(p.systems[0], p.now()).some(r => r.trip[1] === no && r.live);
  await p.pass(2); assert.ok(live('549') && live('548')); assert.ok(Math.abs(runsOn(p.systems[0], t).find(r => r.trip[1] === '549' && r.live).report.time - (t - 780)) < 2, 'each report keeps its own time');
  up = false; await p.pass(200); assert.ok(!live('549') && live('548') && live('550')); assert.equal(p.feeds.status('amtrak').state, 'live'); await p.pass(900); assert.ok(!live('548')); p.end();
});
