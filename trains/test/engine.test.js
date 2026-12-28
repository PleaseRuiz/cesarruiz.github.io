// Dates, distances, the sun, and the engine that says where every train is. Runs on the real timetable files, whatever dates they cover.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { serviceDay, dayOf, back, clock, date, hour } from '../lib/time.js';
import { measure, at, nearest, hav } from '../lib/geo.js';
import { sun, darkness } from '../lib/sun.js';
import { SYSTEMS, line, title, subtitle, vehicle } from '../lib/look.js';
import * as E from '../lib/engine.js';

const s = iso => Date.parse(iso) / 1000;
const load = key => E.system(SYSTEMS.find(x => x.key === key), JSON.parse(fs.readFileSync(new URL(`../data/${key}.json`, import.meta.url))));
/** Noon on the busiest of the last seven days every part of a system's timetable covers. */
function noon(sys) {
  const end = sys.until.reduce((a, b) => a < b ? a : b), days = [0, 1, 2, 3, 4, 5, 6].map(n => dayOf(back(end, n)).zero + 43200);
  return days.reduce((a, b) => E.out(E.runsOn(sys, b), b).length > E.out(E.runsOn(sys, a), a).length ? b : a);
}

test('dates and clock times are California\'s, also on the days the clocks change', () => {
  assert.deepEqual(serviceDay(s('2026-12-24T07:59:59Z')), { ymd: '20261223', dow: 2, zero: s('2026-12-23T08:00:00Z') });
  assert.equal(serviceDay(s('2026-12-24T08:00:00Z')).ymd, '20261224');
  assert.equal(dayOf('20270314').zero, s('2027-03-14T07:00:00Z')); // noon less twelve hours, not midnight
  assert.equal(dayOf('20271107').zero, s('2027-11-07T08:00:00Z'));
  assert.equal(dayOf('20270704').zero, s('2027-07-04T07:00:00Z'));
  assert.equal(back('20270301', 1), '20270228');
  assert.equal(back('20261231', -1), '20270101');
  assert.equal(clock(s('2026-12-25T04:42:00Z')), '8:42 PM');
  assert.equal(date(s('2026-12-25T04:42:00Z')), 'Thu, Dec 24');
  assert.equal(hour(s('2026-12-25T04:42:00Z')), 20.7);
});

test('a place along a track can be found and found again', () => {
  const t = measure([[-122.4, 37.8], [-122.3, 37.8], [-122.3, 37.9]]);
  assert.ok(Math.abs(t.len - hav([-122.4, 37.8], [-122.3, 37.8]) - hav([-122.3, 37.8], [-122.3, 37.9])) < 1);
  for (const d of [0, 1, 5000, 9000, t.len - 1, t.len]) { const [off, back] = nearest(t, at(t, d).p); assert.ok(off < 1 && Math.abs(back - d) < 2, `${d}: ${off}, ${back}`); }
  assert.ok(at(t, 100).e > .99 && at(t, t.len - 100).n > .99);
});

test('the sun sets over the Bay when it should', () => {
  assert.ok(Math.abs(sun(s('2026-12-25T00:55:00Z')).height + .8) < .6);  // sunset 4:55 PM on Christmas Eve
  assert.ok(Math.abs(sun(s('2027-06-21T20:12:00Z')).height - 75.6) < .6); // midsummer noon
  assert.equal(darkness(s('2026-12-24T20:00:00Z')), 0);
  assert.equal(darkness(s('2026-12-25T06:00:00Z')), 1);
});

for (const { key } of SYSTEMS) test(`${key}: every train moves forward, in order, at a believable speed`, () => {
  const sys = load(key), t = noon(sys), runs = E.runsOn(sys, t), fastest = { bart: 37, caltrain: 50, smart: 38, amtrak: 42, muni: 25, vta: 28, ferry: 22 }[key];
  assert.ok(E.out(runs, t).length > 0, 'no trains at noon');
  assert.ok(!E.stale(sys, t) && E.stale(sys, t + 500 * 86400));
  for (const r of runs.filter((_, i) => i % 5 === 0)) {
    const n = r.A.length; let was = -1, off = 0;
    for (let i = 0; i < n; i++) { assert.ok(r.D[i] >= r.A[i], `${r.key} leaves before it arrives`); if (i) assert.ok(r.A[i] >= r.D[i - 1], `${r.key} goes back in time at stop ${i}`); }
    for (let i = 0; i <= 60; i++) { const d = E.where(r, r.D[0] + (r.A[n - 1] - r.D[0]) * i / 60); assert.ok(d >= was, `${r.key} rolls back`); was = d; }
    assert.ok(Math.abs(was - r.pat.d[n - 1]) < 1);
    for (let i = 1; i < n; i++) if ((r.pat.d[i] - r.pat.d[i - 1]) / (r.A[i] - r.D[i - 1] + 60) > fastest) off++;
    assert.ok(off <= n / 10, `${r.key} is too fast between ${off} stops`);
  }
});

test('names and vehicles make sense for every line', () => {
  for (const { key } of SYSTEMS) {
    const sys = load(key), t = noon(sys);
    for (const r of E.runsOn(sys, t)) {
      const l = line(sys, r.pat.route), v = vehicle(r);
      assert.match(l.color, /^#[0-9a-f]{6}$/i); assert.ok(l.id && l.name && v.cars > 0 && v.long > 5);
      for (const x of [title(r), subtitle(r)]) assert.ok(x && !/undefined|null|\s$|  /.test(x), `${r.key}: "${x}"`);
    }
  }
});

test('a train out at midnight belongs to the day it started', () => {
  const sys = load('bart'), t = dayOf(back(serviceDay(noon(sys)).ymd, 1)).zero, all = E.out(E.runsOn(sys, t + 600), t + 600); // ten past midnight
  assert.ok(all.length > 10);
  assert.ok(all.every(r => r.ymd === back(serviceDay(t + 600).ymd, 1)));
  assert.equal(new Set(all.map(r => r.key)).size, all.length);
});

test('live reports move a train, and only that train', () => {
  const sys = load('caltrain'), t = noon(sys), runs = E.runsOn(sys, t), r = E.out(runs, t).find(r => r.pat.d.length > 8 && E.next(r, t) > 1 && E.next(r, t) < r.D.length - 3), others = runs.filter(x => x !== r).map(x => x.A[1]);
  const plain = [...r.A], k = E.next(r, t), put = rep => { sys.live = rep && { trips: new Map([[r.trip[0], rep]]) }; E.apply(sys); };
  put({ stops: [{ id: r.pat.ids[k], arr: plain[k] + 300 }] });
  assert.ok(r.live && r.late === 300 && r.A[k] === plain[k] + 300 && r.A.at(-1) === plain.at(-1) + 300);
  assert.deepEqual(runs.filter(x => x !== r).map(x => x.A[1]), others);
  put({ stops: [], at: at(r.track, E.where({ ...r, A: r.A.map((_, i) => plain[i]), D: r.D.map((x, i) => x - 300) }, t)).p, time: t + 120 }); // seen two minutes late
  assert.ok(Math.abs(r.late - 120) < 45, `late ${r.late}`);
  put({ cancelled: true }); assert.ok(r.cancelled && !E.out(runs, t).includes(r));
  put({ date: '19990101', stops: [{ k, late: 900 }] }); assert.ok(!r.live && !r.cancelled);
  put({ stops: [{ id: 'nowhere', late: 60 }, { k, late: 9e5 }] }); assert.ok(!r.live); // nonsense is ignored
  put(null); assert.deepEqual([...r.A], plain);
});

test('a train that comes on time and leaves late is late from there on, and hours late only on its own day', () => {
  const sys = load('caltrain'), t = noon(sys), runs = E.runsOn(sys, t), r = E.out(runs, t).find(r => r.pat.d.length > 8 && E.next(r, t) > 1 && E.next(r, t) < r.D.length - 3);
  const A = [...r.A], D = [...r.D], k = E.next(r, t), put = rep => { sys.live = { trips: new Map([[r.trip[0], rep]]) }; E.apply(sys); };
  put({ stops: [{ k, arr: A[k], dep: D[k] + 120 }] });
  assert.equal(r.A[k], A[k]); assert.equal(r.D[k], D[k] + 120); assert.equal(r.A[k + 1], A[k + 1] + 120);
  assert.equal(E.lateAt(r, A[k] - 5), 0); assert.equal(E.lateAt(r, A[k] + 5), 120); assert.equal(E.lateAt(r, r.A[k + 1] - 5), 120); assert.equal(E.lateAt(r, r.A.at(-1) + 30), 120);
  put({ stops: [{ k, arr: A[k] + 90, late: 0 }] }); assert.equal(E.lateAt(r, A[k]), 0); assert.equal(E.lateAt(r, r.A[k + 1] - 5), 90); // what the report says itself goes first
  put({ date: r.ymd, stops: [{ k, arr: A[k] + 14000 }] }); assert.ok(r.live && r.A.at(-1) === A.at(-1) + 14000 && E.lateAt(r, t) === 14000);
  put({ stops: [{ k, arr: A[k] + 14000 }] }); assert.ok(!r.live && E.lateAt(r, t) === 0 && r.A.at(-1) === A.at(-1));
  put({ date: r.ymd, stops: [{ k, arr: A[k] - 9000 }] }); assert.ok(!r.live);
});

test('departures are in order, in the future, and never the end of the line', () => {
  for (const { key } of SYSTEMS) {
    const sys = load(key), t = noon(sys);
    for (let i = 0; i < sys.stations.length; i += 3) {
      const d = E.departures(sys, i, t, 6);
      for (const [j, x] of d.entries()) { assert.ok(x.dep >= t && (!j || x.dep >= d[j - 1].dep)); assert.equal(x.run.pat.stops[x.k], i); assert.ok(x.k < x.run.D.length - 1); }
    }
  }
});
