// The page's code on the timetables as they are this week. The refresh runs this on every new file, so nothing here may name a date, a trip or a station.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SYSTEMS, line, title, subtitle, vehicle } from '../lib/look.js';
import { system, runsOn, out, where, borrowed } from '../lib/engine.js';
import { back, dayOf } from '../lib/time.js';
import { bundles } from '../lib/bundles.js';
import { through } from '../lib/day.js';
import { plans } from '../lib/planner.js';
import { search } from '../lib/search.js';

for (const look of SYSTEMS.filter(s => !process.env.TRAINS || s.key === process.env.TRAINS)) test(`the page can use data/${look.key}.json`, () => {
  const sys = system(look, JSON.parse(readFileSync(new URL(`../data/${look.key}.json`, import.meta.url)))), end = sys.until.reduce((a, b) => a < b ? a : b), noon = dayOf(back(end, 1)).zero + 43200;
  const busy = Array.from({ length: 7 }, (_, i) => noon - i * 86400).map(t => [out(runsOn(sys, t), t), t]).sort((a, b) => b[0].length - a[0].length)[0], [runs, t] = busy;
  assert.ok(runs.length, 'nothing runs at noon in its last week');
  for (const part of sys.until.keys()) assert.ok(!borrowed(sys, part, runs[0].ymd) && borrowed(sys, part, back(sys.until[part], -1)).after && borrowed(sys, part, '20200101').before);
  const fastest = { bart: 37, caltrain: 50, smart: 38, amtrak: 42, muni: 25, vta: 28, ferry: 22 }[look.key]; // metres a second, with a minute to spare between stops
  for (const r of runsOn(sys, t).filter((_, i) => i % 5 === 0)) { // forward, in order, at a believable speed
    const n = r.A.length; let was = -1, off = 0;
    for (let i = 0; i < n; i++) { assert.ok(r.D[i] >= r.A[i], `${r.key} leaves before it arrives`); if (i) assert.ok(r.A[i] >= r.D[i - 1], `${r.key} goes back in time at stop ${i}`); }
    for (let i = 0; i <= 60; i++) { const d = where(r, r.D[0] + (r.A[n - 1] - r.D[0]) * i / 60); assert.ok(d >= was, `${r.key} rolls back`); was = d; }
    assert.ok(Math.abs(was - r.pat.d[n - 1]) < 1);
    for (let i = 1; i < n; i++) if ((r.pat.d[i] - r.pat.d[i - 1]) / (r.A[i] - r.D[i - 1] + 60) > fastest) off++;
    assert.ok(off <= n / 10, `${r.key} is too fast between ${off} stops`);
  }
  const lines = bundles([sys]);
  for (const r of runs) { const d = where(r, t); assert.ok(d >= 0 && d <= r.track.len + 1 && Number.isFinite(lines.side(r, d))); }
  for (const r of runsOn(sys, t)) { // every line has its name and colour, every train its words
    const l = line(sys, r.pat.route), v = vehicle(r); assert.match(l.color, /^#[0-9a-f]{6}$/i); assert.ok(l.id && l.name && v.cars > 0 && v.long > 5);
    for (const x of [title(r), subtitle(r)]) assert.ok(x && !/undefined|null|\s$|  /.test(x), `${r.key}: "${x}"`);
  }
  assert.ok(through(sys, t).some(n => n));
  const r = runs[0], [a, b] = [r.pat.stops[0], r.pat.stops[r.pat.stops.length - 1]];
  assert.equal(search([sys], sys.stations[a][0])[0]?.name, sys.stations[a][0]);
  if (a !== b) assert.ok(plans({ systems: [sys], from: { sys, i: a }, to: { sys, i: b }, at: r.D[0] - 60 })[0]?.legs.length, `no trip from ${sys.stations[a][0]} to ${sys.stations[b][0]}`);
  // Long after the timetable has run out there are still trains on every weekday that has them now.
  const count = ymd => { const day = dayOf(ymd); return runsOn(sys, day.zero + 43200).filter(r => r.ymd === ymd).length; }, usual = d => { const n = [1, 2, 3, 4, 5, 6].map(w => count(back(end, 7 * w + d))).sort((a, b) => a - b); return n[3]; };
  const later = n => { let y = end; for (let i = 0; i < n; i++) y = back(y, -1); return y; };
  for (let d = 1; d <= 7; d++) { const now = count(later(28 + d)), was = usual(7 - d); assert.ok(now >= was * .5, `${later(28 + d)}: ${now} trains, usually ${was}`); }
});
