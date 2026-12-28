import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, write } from '../ui/link.js';
import { runsOn } from '../lib/engine.js';
import { all } from './frozen.js';

const list = all(), sys = Object.fromEntries(list.map(s => [s.key, s])), NOON = 1797969600 + 30 * 60; // Tue, Dec 22, 2026, 12:30 PM
const at = (key, name) => ({ sys: sys[key], i: sys[key].stations.findIndex(s => s[0] === name) }), sent = /^#[\w.%~+-]+$/; // what a message still sees as one address

test('every station has an address of its own that leads back to it', () => {
  const seen = new Set();
  for (const s of list) s.stations.forEach((_, i) => { const hash = write({ kind: 'station', sys: s, i }), c = read(hash, list); assert.ok(c && c.sys === s && c.i === i, hash); assert.match(hash, sent); assert.ok(!seen.has(hash), hash); seen.add(hash); });
});

test('a train\'s address leads to that train on that day, whatever its number looks like', () => {
  for (const s of list) for (const run of runsOn(s, NOON)) { const hash = write({ kind: 'train', run }); assert.match(hash, sent); assert.deepEqual(read(hash, list), { kind: 'train', key: run.key }); }
});

test('a trip\'s address keeps both ends and the time, but never where somebody is', () => {
  const from = at('bart', 'Fruitvale'), to = at('vta', 'Santa Clara');
  for (const [when, t] of [['now', 0], ['leave', NOON], ['by', NOON + 11 * 3600]]) assert.deepEqual(read(write({ kind: 'trip', from, to, when, at: t }), list), { kind: 'trip', from, to, when, at: t });
  assert.equal(write({ kind: 'trip', from, to: at('bart', 'Embarcadero'), when: 'by', at: NOON }), '#trip-fruitvale-bart-to-embarcadero-bart-arrive-20261222-1230');
  assert.equal(write({ kind: 'trip', from: { at: [-122.27, 37.8], name: 'Where you are' }, to, when: 'now', at: 0 }), '');
  assert.equal(write({ kind: 'trip', from, to: null, when: 'now', at: 0 }), ''); assert.equal(write(undefined), ''); assert.equal(write({ kind: 'notices' }), '');
});

test('broken, foreign and early addresses open nothing', () => {
  for (const x of ['', '#', '#map', '#station-', '#station-atlantis', '#station-%', '#train-bart-1', '#train-bart-%E0%A4%A-20261222', '#train-tube-1-20261222', '#trip-fruitvale', '#trip-fruitvale-to-', '#trip-fruitvale-to-atlantis', '#trip-to-to-to', '#:~:text=bart', '#station-<img src=x>']) assert.equal(read(x, list) || null, null, x);
  assert.equal(read(write({ kind: 'station', ...at('bart', 'Fremont') }), [sys.amtrak]), null); assert.equal(read('#station-fremont', list).sys.key, 'bart'); // Amtrak has a Fremont too, 2.7 km away
  assert.equal(read('#station-fruitvale', []), null); assert.equal(read('#train-bart-1-20261222', [sys.muni]), null); assert.equal(read('#trip-fruitvale-to-embarcadero', [sys.smart]), null);
  assert.equal(read('#trip-fruitvale-to-embarcadero-leave-99999999-9999', list)?.when ?? 'leave', 'leave'); // nonsense, but no error
});
