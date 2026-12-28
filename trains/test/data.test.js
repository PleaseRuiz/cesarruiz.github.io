// The timetable files themselves: whole, consistent, and on the map. TRAINS=vta checks only that one (the weekly refresh asks file by file).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SYSTEMS } from '../lib/look.js';

for (const { key } of SYSTEMS.filter(s => !process.env.TRAINS || s.key === process.env.TRAINS)) test(`data/${key}.json holds together`, () => {
  const d = JSON.parse(fs.readFileSync(new URL(`../data/${key}.json`, import.meta.url)));
  assert.equal(d.key, key);
  for (const u of d.until) assert.match(u, /^20\d{6}$/);
  for (const r of d.routes) assert.ok(r.length === 5 && /^#[0-9a-f]{6}$/i.test(r[1]) && ['metro', 'rail', 'tram', 'streetcar', 'cable', 'ferry', 'shuttle'].includes(r[3]) && r[4] < d.until.length, JSON.stringify(r));
  for (const [name, lon, lat, id, rank] of d.stations) {
    assert.ok(name && name === name.trim() && !/[<>]|\s\s|undefined/.test(name), name);
    assert.ok(lon > -123.7 && lon < -120.8 && lat > 36.5 && lat < 39.1, `${name} is off the map`);
    assert.ok(id && [0, 1, 2].includes(rank));
  }
  for (const p of d.patterns) {
    assert.ok(d.routes[p.route] && d.shapes[p.shape]?.length > 1 && p.to);
    assert.ok(p.stops.length > 1 && p.stops.length === p.ids.length && p.stops.length === p.d.length);
    assert.ok(p.stops.every(i => d.stations[i]));
    for (let i = 1; i < p.d.length; i++) assert.ok(p.d[i] > p.d[i - 1], `stops out of order towards ${p.to}`);
  }
  for (const s of Object.values(d.services)) assert.ok(/^[01]{7}$/.test(s.days) && s.start <= s.end || s.add.length, JSON.stringify(s));
  const seen = new Set();
  for (const [id, , pat, prof, base, svc] of d.trips) {
    assert.ok(d.patterns[pat] && d.services[svc] && base >= 0 && base < 30 * 3600);
    assert.equal(d.profiles[prof].length, d.patterns[pat].stops.length * 2);
    assert.ok(!seen.has(id + svc), `trip ${id} is there twice`); seen.add(id + svc);
  }
});

if (!process.env.TRAINS || process.env.TRAINS === 'muni') test('San Francisco\'s required notice is kept with its data', () => {
  assert.match(JSON.parse(fs.readFileSync(new URL('../data/muni.json', import.meta.url))).note, /Reproduced with permission granted by the City and County of San Francisco/);
});
