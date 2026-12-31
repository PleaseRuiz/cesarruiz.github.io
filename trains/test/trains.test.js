// Drawn trains stand where the timetable, or the latest live report, puts them. No graphics card needed: only their places are asked for.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { runsOn, out, apply, where } from '../lib/engine.js';
import { trainsLayer } from '../map/trains.js';
import { frozen } from './frozen.js';

const map = { getCenter: () => ({ lng: -122.27, lat: 37.8 }), getZoom: () => 18, getTerrain: () => null, triggerRepaint() {}, on() {}, off() {} };
/** A layer with BART's trains, and a way to let time pass at 60 pictures a second. */
function show(t) {
  const sys = frozen('bart'), layer = trainsLayer({ map, bundle: { lines: [], side: () => 0 }, height: () => 0, still: false }); let ms = 1e6; mock.method(performance, 'now', () => ms);
  const all = () => out(runsOn(sys, t), t), pass = (secs, each = () => {}) => { for (let i = 0; i < secs * 60; i++) { ms += 1000 / 60; t += 1 / 60; layer.frame(t); each(); } };
  layer.set(all()); layer.frame(t); return { sys, layer, all, pass, off: r => layer.spot(r).d - where(r, t), late: (r, late) => { sys.live = { time: t, source: 'BART', trips: new Map([...sys.live?.trips || [], [r.trip[0], { late, date: r.ymd }]]) }; apply(sys); } };
}
const NOON = 1797969600 + 30 * 60; // Tue, Dec 22, 2026, 12:30 PM

test('the first live report of a train that is late puts it where it is, within seconds', () => {
  const { all, pass, off, late } = show(NOON), some = all().filter(r => r.A[r.A.length - 1] > NOON + 1500 && r.D[0] < NOON - 900).slice(0, 12); assert.ok(some.length > 8); pass(1);
  for (const r of some) late(r, 180); assert.ok(some.filter(r => off(r) > 1000).length > 5, 'three minutes make a good way');
  pass(4); for (const r of some) assert.ok(Math.abs(off(r)) < 120, `${r.key} is still drawn ${Math.round(off(r))} m off`); mock.restoreAll();
});

test('a train that turns out to be still in the station it just left waits for its time, and does not race back', () => {
  const { all, pass, late, layer } = show(NOON), some = all().filter(r => r.A[r.A.length - 1] > NOON + 1500 && r.D[0] < NOON - 900).slice(0, 12); for (const r of some) late(r, 0); pass(5);
  const last = new Map(some.map(r => [r, layer.spot(r).d])); let now = NOON + 5; for (const r of some) late(r, 85); // most are between stations, some have just left one
  pass(130, () => { now += 1 / 60; for (const r of some) { const { d } = layer.spot(r); assert.ok(d > last.get(r) - .01, `${r.key} went back`); last.set(r, d); } });
  for (const r of some) assert.ok(Math.abs(layer.spot(r).d - where(r, now)) < 120, `${r.key} is still ${Math.round(layer.spot(r).d - where(r, now))} m off`); mock.restoreAll();
});

test('after that a small correction never makes a train go backwards, and a large one does not take minutes', () => {
  const { all, pass, off, late, layer } = show(NOON), some = all().filter(r => r.A[r.A.length - 1] > NOON + 1500 && r.D[0] < NOON - 900).slice(0, 12); for (const r of some) late(r, 60); pass(5);
  for (const r of some) late(r, 75); const last = new Map(); let small = 0;
  pass(20, () => { for (const r of some) { const { d } = layer.spot(r); assert.ok(!(d < last.get(r) - .01), `${r.key} went back`); last.set(r, d); } });
  for (const r of some) { small++; late(r, 240); } assert.ok(small && some.some(r => off(r) > 1500)); pass(45); for (const r of some) assert.ok(Math.abs(off(r)) < 120, `${r.key} is still drawn ${Math.round(off(r))} m off`); mock.restoreAll();
});
