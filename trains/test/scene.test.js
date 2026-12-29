// What the map is given to draw: station markers while the timetables come in one by one, and buildings around the landmarks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { bundles } from '../lib/bundles.js';
import { stations, markers } from '../map/network.js';
import { packs } from '../map/packs.js';
import { cleared } from '../map/scene.js';
import { at, hav } from '../lib/geo.js';
import { all } from './frozen.js';

test('a railroad station is marked where most of its trains stop', () => {
  const list = all().filter(s => ['bart', 'caltrain', 'smart', 'amtrak'].includes(s.key)), bundle = bundles(list), wrong = [];
  for (const { sys, i, name, p } of stations(bundle, list)) {
    let near = 0, n = 0; for (const t of sys.trips) { const pat = sys.patterns[t[2]]; if (sys.key === 'bart' && /Grey/.test(sys.routes[pat.route].join())) continue; const k = pat.stops.indexOf(i); if (k < 0) continue; n++; if (hav(at(sys.tracks[pat.shape], pat.d[k]).p, p) < 100) near++; }
    if (n && near < n * .6) wrong.push(`${sys.key} ${name}: ${near} of ${n}`);
  }
  assert.deepEqual(wrong, []);
});

test('every station gets its marker, however the timetables come in', () => {
  const list = all(), marks = systems => new Map(markers(stations(bundle, systems)).features.map(f => [`${f.properties.k}/${f.properties.i}`, JSON.stringify(f)]));
  let sides = { lines: [], side: () => 0 }; const bundle = { get lines() { return sides.lines; }, side: (run, d) => sides.side(run, d) }; // the object app.js hands over: always the same one
  marks(list); // drawn too early, before any line was laid out
  for (const keys of [['bart'], ['bart', 'smart', 'vta'], list.map(s => s.key)]) { const some = list.filter(s => keys.includes(s.key)); sides = bundles(some); marks(some); }
  const now = marks(list), fresh = all(); sides = bundles(fresh); const right = marks(fresh); assert.equal(now.size, right.size); for (const [k, v] of right) assert.equal(now.get(k), v, k);
  for (const s of list) assert.ok([...right.keys()].some(k => k.startsWith(s.key + '/')), s.key);
});

test('every file of map pictures is there, and none that the map does not know', () => {
  const home = new URL('../scenery/', import.meta.url), index = JSON.parse(readFileSync(new URL('index.json', home))), named = [...new Set(Object.values(index).flatMap(s => Object.values(s.packs).map(([file]) => file)))]; // a small one can hold several regions
  assert.deepEqual(readdirSync(home, { recursive: true }).filter(f => f.endsWith('.pack')).sort(), named.sort()); assert.ok(named.length > 100);
});

/** The layers of a vector tile: name, bytes, and each feature's bytes and polygons (outer ring first). */
function layers(bytes) {
  const fields = b => { const out = []; let i = 0; const next = () => { let v = 0, k = 1, c; do { c = b[i++]; v += (c & 127) * k; k *= 128; } while (c > 127); return v; }; while (i < b.length) { const tag = next(), kind = tag & 7; if (kind === 2) { const n = next(); out.push([tag >> 3, b.subarray(i, i += n)]); } else out.push([tag >> 3, kind === 0 ? next() : (i += kind === 1 ? 8 : 4, 0)]); } assert.equal(i, b.length); return out; };
  const polygons = b => {
    const v = []; for (let i = 0, x = 0, k = 1; i < b.length; i++) { x += (b[i] & 127) * k; k *= 128; if (b[i] < 128) { v.push(x); x = 0; k = 1; } } const rings = [], back = n => n & 1 ? -(n + 1) / 2 : n / 2; let x = 0, y = 0;
    for (let i = 0; i < v.length;) { const c = v[i++], n = c >> 3; if ((c & 7) === 1) rings.push([]); if ((c & 7) < 3) for (let j = 0; j < n; j++) rings.at(-1).push([x += back(v[i++]), y += back(v[i++])]); }
    const area = r => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0), turn = Math.sign(area(rings[0])), out = []; for (const r of rings) Math.sign(area(r)) === turn ? out.push([r]) : out.at(-1).push(r); return out;
  };
  return fields(bytes).filter(([f]) => f === 3).map(([, b]) => { const f = fields(b), name = new TextDecoder().decode(f.find(([n]) => n === 1)[1]); return { name, bytes: b, rest: f.filter(([n]) => n !== 2).map(([n, v]) => [n, v?.length ? Buffer.from(v).toString('hex') : v]), features: f.filter(([n]) => n === 2).map(([, b]) => { const g = fields(b); return { bytes: b, tags: JSON.stringify(g.filter(([n]) => n !== 4).map(([n, v]) => [n, v?.length ? [...v] : v])), polygons: name === 'building' ? polygons(g.find(([n]) => n === 4)[1]) : null }; }) }; });
}

test('around a landmark its own block goes, and nothing else in the picture changes', async () => {
  const real = globalThis.fetch; let index; globalThis.fetch = async url => new Response(readFileSync(new URL('../scenery/' + url, import.meta.url)));
  try {
    index = await packs({ addProtocol() {} }, ''); const clear = JSON.parse(readFileSync(new URL('../scenery/clear.json', import.meta.url))), n = 2 ** 13, tiles = new Map(); let removed = 0;
    for (const [lon, lat, m] of clear) { const x = (lon + 180) / 360 * n, y = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n, k = `${Math.floor(x)}/${Math.floor(y)}`; if (!tiles.has(k)) tiles.set(k, []); tiles.get(k).push([(x % 1) * 4096, (y % 1) * 4096, m * 4096 * n / (40075016.7 * Math.cos(lat * Math.PI / 180))]); }
    assert.ok(tiles.size >= 4);
    for (const [k, spots] of tiles) {
      const packed = await index.tile('detail', 13, ...k.split('/').map(Number)); if (!packed) continue; const old = new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
      const was = layers(old), is = layers(new Uint8Array(cleared(old, spots))), inside = p => { const xs = p[0].map(q => q[0]), ys = p[0].map(q => q[1]), w = Math.min(...xs), e = Math.max(...xs), a = Math.min(...ys), b = Math.max(...ys); return spots.some(([x, y, r]) => Math.hypot((w + e) / 2 - x, (a + b) / 2 - y) < r && Math.max(e - w, b - a) < 3 * r); };
      assert.deepEqual(is.map(l => l.name), was.map(l => l.name));
      was.forEach((l, i) => {
        if (l.name !== 'building') return assert.ok(Buffer.from(l.bytes).equals(Buffer.from(is[i].bytes)), l.name); assert.deepEqual(is[i].rest, l.rest);
        const should = l.features.map(f => ({ tags: f.tags, polygons: f.polygons.filter(p => !inside(p)) })).filter(f => f.polygons.length); removed += l.features.reduce((s, f) => s + f.polygons.filter(inside).length, 0);
        assert.deepEqual(is[i].features.map(({ tags, polygons }) => ({ tags, polygons })), should);
      });
    }
    assert.ok(removed >= 4, `${removed} blocks`);
  } finally { globalThis.fetch = real; }
});
