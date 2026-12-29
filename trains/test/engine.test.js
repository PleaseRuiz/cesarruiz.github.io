// Dates, distances, the sun, and the engine that says where every train is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serviceDay, dayOf, back, clock, date, hour } from '../lib/time.js';
import { measure, straighten, at, nearest, hav, RAD, M } from '../lib/geo.js';
import { sun, darkness } from '../lib/sun.js';
import { SYSTEMS } from '../lib/look.js';
import * as E from '../lib/engine.js';
import { frozen } from './frozen.js';

const s = iso => Date.parse(iso) / 1000;
const load = frozen;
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

test('no railroad train is drawn folded: a hop beside a stop is straightened out, a real curve stays, distances stay as they were', () => {
  const place = (e, n) => [-122.4 + e / M / Math.cos(37.8 * RAD), 37.8 + n / M], turns = t => t.line.slice(1, -1).map((p, i) => { const a = t.line[i], b = t.line[i + 2], k = Math.cos(p[1] * RAD), e = (p[0] - a[0]) * k, n = p[1] - a[1], x = (b[0] - p[0]) * k, y = b[1] - p[1]; return Math.abs(Math.atan2(e * y - n * x, e * x + n * y)) / RAD; });
  const side = measure([[0, 0], [0, 500], [9, 501], [9, 900]].map(p => place(...p))), both = measure([[0, 0], [0, 500], [1, 508], [-6, 505], [-6, 900]].map(p => place(...p))), curve = measure([[0, 0], [0, 500], [15, 515], [400, 515]].map(p => place(...p)));
  for (const t of [side, both]) { const s = straighten(t); assert.ok(Math.max(...turns(t)) > 60 && Math.max(...turns(s)) < 5 && s.len === t.len, turns(s).join()); s.line.forEach((p, i) => assert.ok(hav(p, t.line[i]) < 12)); }
  assert.deepEqual(straighten(curve).line, curve.line);
  // At a terminal the file may lead from the station's door to the rails at a right angle. A waiting train stands on the rails, whichever way the file is read.
  const door = measure([[0, 0], [0, 80], [400, 80], [800, 90]].map(p => place(...p))), back = measure([...door.line].reverse()), s = straighten(door, 100), r = straighten(back, 100);
  for (const t of [s, r]) assert.ok(Math.max(...turns(t)) < 5 && Math.abs(t.len - door.len) < .01); assert.ok(hav(s.line[0], place(-80, 80)) < 1 && hav(r.line[3], place(-80, 80)) < 1); assert.deepEqual(straighten(door).line, door.line, 'street corners stay');
  for (const sys of ['caltrain', 'smart', 'bart', 'amtrak'].map(load)) sys.tracks.forEach((t, k) => { // no two sharp turns within the length of a car, except where a train turns back (San Francisco Airport)
    const sharp = turns(t).map((a, i) => [a, t.cum[i + 1]]).filter(([a, d]) => a > 60 && a < 150 && d > 60 && t.len - d > 60); sharp.forEach(([, d], i) => assert.ok(!i || d - sharp[i - 1][1] > 26, `${sys.key} track ${k} at ${Math.round(d)} m`)); });
});

test('where the timetable gives one time for a stop, a train comes in and stands before it leaves, and the times shown stay the timetable\'s', () => {
  let stops = 0;
  for (const key of ['caltrain', 'bart', 'muni', 'vta']) { const sys = load(key), t = noon(sys);
    for (const r of E.out(E.runsOn(sys, t), t)) { const { A, D, prof, base, pat: { d } } = r; assert.ok(!r.live);
      for (let k = 1; k < D.length - 1; k++) { const come = E.comes(r, k), on = D[k - 1]; if (A[k] <= on) continue;
        assert.equal(A[k], base + prof[2 * k]); assert.ok(come <= A[k] && come - on >= .79 * (A[k] - on), `${key}: on its way for most of the time`); if (A[k] === D[k]) stops++;
        assert.ok(A[k] < D[k] || come < D[k]); assert.equal(E.where(r, come + .1), d[k]); assert.equal(E.where(r, D[k] - .1), d[k]); assert.ok(d[k] - d[k - 1] < 50 || E.where(r, come - 5) < d[k]); } } }
  assert.ok(stops > 1000, `${stops} such stops`);
  const sys = load('caltrain'), r = E.runsOn(sys, noon(sys))[40]; E.plan(r, { late: 60 }); assert.equal(E.comes(r, 3), r.A[3]); E.plan(r, null); // a live report says when it comes: nothing is made up then
});

test('the sun sets over the Bay when it should', () => {
  assert.ok(Math.abs(sun(s('2026-12-25T00:55:00Z')).height + .8) < .6);  // sunset 4:55 PM on Christmas Eve
  assert.ok(Math.abs(sun(s('2027-06-21T20:12:00Z')).height - 75.6) < .6); // midsummer noon
  assert.equal(darkness(s('2026-12-24T20:00:00Z')), 0);
  assert.equal(darkness(s('2026-12-25T06:00:00Z')), 1);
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
  put({ stops: [], late: 120 }); // seen two minutes late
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
      for (const [j, x] of d.entries()) { assert.ok(x.dep >= t && (!j || x.dep >= d[j - 1].dep)); assert.equal(x.run.pat.stops[x.k], i); assert.ok(x.k < x.run.D.length - 1 || x.run.pat.on); }
    }
  }
});

test('a train that goes on beyond the map is on the board of its last station here, and out until it leaves', () => {
  const sys = load('amtrak'), at = (n, h) => E.departures(sys, sys.stations.findIndex(s => s[0] === n), dayOf('20261229').zero + h * 3600, 40).filter(d => d.run.ymd === '20261229');
  assert.deepEqual(at('Stockton', 0).filter(d => d.run.pat.on).map(d => [d.run.trip[1], d.run.pat.on]), ['710', '712', '714', '718', '716'].map(n => [n, 'Bakersfield']));
  assert.ok(at('Sacramento', 12).some(d => d.run.pat.on === 'Seattle')); assert.ok(at('Salinas', 6).some(d => d.run.pat.on === 'Los Angeles'));
  const { run, dep, k } = at('Stockton', 0).find(d => d.run.pat.on); assert.equal(k, run.D.length - 1); assert.equal(E.over(run), dep); assert.equal(run.end, dep);
  assert.ok(dep > run.A[k] + 60, 'it stands there a while'); assert.equal(E.out([run], dep - 5).length, 1); assert.equal(E.out([run], dep + 41).length, 0);
});

test('a train that only lets people off is not on the board', () => {
  const sys = load('amtrak'), day = dayOf('20261229').zero, zephyr = E.runsOn(sys, day + 43200).find(r => r.trip[1] === '5' && r.ymd === '20261229'); assert.ok(zephyr.pat.noentry.length);
  for (const [k, s] of zephyr.pat.stops.entries()) if (k < zephyr.D.length - 1) assert.equal(E.departures(sys, s, day, 200).some(d => d.run === zephyr), !zephyr.pat.noentry.includes(k), sys.stations[s][0]);
});

test('before its first day a timetable borrows its first ordinary week, and says so', () => {
  const sys = load('amtrak'), count = ymd => E.out(E.runsOn(sys, dayOf(ymd).zero + 43200), dayOf(ymd).zero + 43200).length;
  assert.equal(count('20261218'), count('20270108')); assert.ok(count('20261218') >= 7, 'a Friday before Christmas'); assert.ok(count('20261212') > 3, 'a Saturday');
  assert.deepEqual(E.borrowed(sys, 0, '20261218'), { before: '20261220' }); assert.equal(E.borrowed(sys, 0, '20261220'), null); assert.equal(E.borrowed(sys, 1, '20261218'), null); assert.deepEqual(E.borrowed(sys, 1, '20270702'), { after: '20270701' });
  assert.ok(count('19990105') > 3 && count('20990105') > 3, 'a hundred years away it still answers');
});

test('past its end a timetable repeats its last ordinary week, not a holiday', () => {
  const sys = frozen('caltrain'), count = ymd => E.runsOn(sys, dayOf(ymd).zero + 43200).filter(r => r.ymd === ymd).length; // it ends on Sunday, Jan 31, 2027
  assert.equal(count('20270127'), 79, 'the last Wednesday has trains of its own'); assert.equal(count('20270120'), 112);
  for (const wednesday of ['20270203', '20270210', '20270303', '20280202']) assert.equal(count(wednesday), 112, wednesday);
  for (const key of ['smart', 'vta', 'muni', 'ferry', 'bart', 'amtrak']) { const s = frozen(key), t = dayOf('20280608').zero + 43200; assert.ok(E.out(E.runsOn(s, t), t).length, key); }
});

test('a look at other days leaves the trains in use as they are', () => {
  const sys = frozen('smart'), t = dayOf('20261222').zero + 43200, mine = E.runsOn(sys, t)[0];
  for (let i = 1; i < 30; i++) { E.runsOn(sys, t + 86400 * i * 2); assert.equal(E.runsOn(sys, t)[0], mine); }
  assert.ok(sys.days.size <= 6);
});
