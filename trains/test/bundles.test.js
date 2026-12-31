// Lines side by side, checked on the real timetables' tracks by measuring what is drawn, not by looking inside bundles.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { line } from '../lib/look.js';
import { all as load } from './frozen.js';
import { hav, measure, at, nearest } from '../lib/geo.js';
import { bundles, gapAt, GAP } from '../lib/bundles.js';

const all = load();
const of = (...keys) => all.filter(s => keys.includes(s.key)), core = of('bart', 'caltrain', 'smart', 'amtrak'), rail = new Set(core.map(s => s.key));
const map = bundles(all), get = (key, id) => map.lines.find(l => l.sys.key === key && l.id === id);
const starts = new Map(map.lines.map(l => { let d = 0; return [l, l.pieces.map(p => { const from = d; d += measure(p.coords).len; return from; })]; }));
const drawnAt = (l, d) => { const s = starts.get(l); let i = s.length - 1; while (i && s[i] > d) i--; return l.pieces[i].side; };
const SFO = [-122.3921, 37.6162]; // in and out over the same half mile, where a line passes itself
const facing = (a, b) => a.e * b.e + a.n * b.n;
const ends = (l, c) => Math.min(hav(l.track.line[0], c), hav(l.track.line.at(-1), c));
const same = (a, b) => (rail.has(a.sys.key) && rail.has(b.sys.key)) || a.sys === b.sys;
/** The sides of some lines where they pass nearest to a spot, all measured to the right of someone heading (e, n). */
const across = (ids, q, e, n, key = 'bart') => ids.map(id => { const l = get(key, id), d = nearest(l.track, q)[1]; return drawnAt(l, d) * Math.sign(facing(at(l.track, d), { e, n })) + 0; });

test('the gap grows with the zoom', () => {
  for (const [z, g] of GAP) assert.equal(gapAt(z), g);
  assert.equal(gapAt(3), GAP[0][1]); assert.equal(gapAt(20), GAP.at(-1)[1]); assert.ok(Math.abs(gapAt(11.5) - 4.6) < 1e-9);
});

test('one entry for each line: its longest version, whole, and its branches', () => {
  for (const sys of all) {
    const longest = {}; for (const p of sys.patterns) { const { id } = line(sys, p.route); longest[id] = Math.max(longest[id] || 0, sys.tracks[p.shape].len); }
    const mine = map.lines.filter(l => l.sys === sys); assert.deepEqual(mine.map(l => l.id).sort(), Object.keys(longest).sort());
    for (const l of mine) {
      assert.equal(l.track.len, longest[l.id]);
      assert.ok(Math.abs(l.pieces.reduce((t, p) => p.branch ? t : t + measure(p.coords).len, 0) - measure(l.track.line).len) < 5, `${l.id} is drawn from end to end`);
      l.pieces.forEach((p, i) => {
        assert.ok(p.coords.length > 1 && Number.isFinite(p.side)); const q = l.pieces[i - 1];
        if (q && p.branch === q.branch) assert.ok(hav(q.coords.at(-1), p.coords[0]) < .1);
        if (p.branch && p.branch !== q.branch) { // a branch leaves its line where the line is drawn, unless it begins there
          const c = p.coords[0], [off, d] = nearest(l.track, c); if (off < 20 && ends(l, c) > 400) assert.ok(Math.abs(p.side - drawnAt(l, d) * Math.sign(facing(at(measure(p.coords), 0), at(l.track, d)))) < .15, `${l.id} at ${c}`);
        }
      });
    }
  }
});

test('a line on its own sits on its true track', () => {
  for (const l of map.lines) if (l.sys.key === 'ferry' || l.sys.key === 'smart') assert.ok(l.pieces.every(p => p.side === 0));
  assert.deepEqual(across(['Yellow'], [-121.945, 38.003], 1, 0), [0]); // North Concord
  assert.deepEqual(across(['Blue'], [-121.99, 37.695], 1, 0).map(Math.abs), [0]); // Dublin Canyon
});

test('BART in the usual order, evenly about the track', () => {
  assert.deepEqual(across(['Red', 'Yellow', 'Green', 'Blue'], [-122.34, 37.808], 1, 0), [-1.5, -.5, .5, 1.5]); // the Transbay Tube, heading for Oakland
  assert.deepEqual(across(['Red', 'Yellow', 'Green', 'Blue'], [-122.408, 37.784], .7, .7), [-1.5, -.5, .5, 1.5]); // Market Street
  assert.deepEqual(across(['Red', 'Yellow', 'Orange'], [-122.2685, 37.819], .2, 1), [-1, 0, 1]); // downtown Oakland, heading north
  assert.deepEqual(across(['Orange', 'Green'], [-121.93, 37.465], .4, -.9), [-.5, .5]); // south of Warm Springs
});

test('neighbors of different railroads', () => {
  const sj = [-121.925, 37.345], [c] = across(['caltrain'], sj, .7, -.7, 'caltrain'), [a] = across(['Capitol Corridor'], sj, .7, -.7, 'amtrak');
  assert.equal(Math.abs(c), .5); assert.equal(c, -a);
  const eo = [-122.21, 37.765], b = across(['Orange', 'Green', 'Blue'], eo, .7, -.7), [d] = across(['Capitol Corridor'], eo, .7, -.7, 'amtrak');
  assert.deepEqual([...b, d], [-1.5, -.5, .5, 1.5]); // the Capitol Corridor runs on the Bay side
  const uc = [-122.03, 37.605], h = across(['Orange', 'Green'], uc, .7, -.7), [f] = across(['Capitol Corridor'], uc, .7, -.7, 'amtrak');
  assert.deepEqual([f, ...h], [-1, 0, 1]); // and on the hill side in Union City
  const [z] = across(['California Zephyr'], [-122.3, 37.89], 0, 1, 'amtrak'), [k] = across(['Capitol Corridor'], [-122.3, 37.89], 0, 1, 'amtrak'), [g] = across(['Gold Runner'], [-122.3, 37.89], 0, 1, 'amtrak');
  assert.equal(z, k); assert.equal(Math.abs(g - k), 1); // one color, one place
});

test('railroads that run apart keep the order they have on the ground', () => {
  let n = 0, wrong = 0;
  for (const a of map.lines) for (const b of map.lines) {
    if (a.sys === b.sys || !['bart', 'caltrain'].includes(a.sys.key) || b.sys.key !== 'amtrak' || a.kind === 'shuttle') continue;
    for (let d = 0; d < a.track.len; d += 200) {
      const p = at(a.track, d), [off, e] = nearest(b.track, p.p), q = at(b.track, e), f = Math.sign(facing(p, q)); if (off < 70 || off > 200 || Math.abs(facing(p, q)) < .9) continue;
      const right = (q.p[0] - p.p[0]) * p.n * .79 - (q.p[1] - p.p[1]) * p.e, gap = f * drawnAt(b, e) - drawnAt(a, d);
      if (Math.abs(gap) < .5) continue; n++; if (gap * right < 0) wrong++;
    }
  }
  assert.ok(n > 100 && wrong / n < .03, `${wrong} of ${n} spots the wrong way round`);
});

test('lines on one track never lie on top of each other, except where they cross to part', () => {
  let seen = 0, on = 0; const odd = [];
  for (const a of map.lines) for (const b of map.lines) {
    if (map.lines.indexOf(a) >= map.lines.indexOf(b) || a.sys.key === 'ferry' || !same(a, b) || a.color === b.color || a.id === 'Event-Special') continue;
    const step = rail.has(a.sys.key) ? 200 : 60, close = [];
    for (let d = step; d < a.track.len; d += step) {
      const p = at(a.track, d), [off, e] = nearest(b.track, p.p), f = facing(p, at(b.track, e));
      close.push(off < 15 && Math.abs(f) > .9 && e > 1 && e < b.track.len - 1 && hav(p.p, SFO) > 1000 ? Math.abs(drawnAt(a, d) - Math.sign(f) * drawnAt(b, e)) : NaN);
    }
    close.forEach((gap, i) => {
      if (Number.isNaN(gap)) return; seen++; if (gap > (rail.has(a.sys.key) ? .85 : .45)) return; // light rail is drawn closer together
      on++; const reach = close.slice(Math.max(0, i - 6), i + 7); // about a kilometer of railroad, or a few blocks
      if (reach.length === 13 && !reach.some(Number.isNaN)) odd.push(`${a.id}/${b.id} at ${((i + 1) * step / 1000).toFixed(1)} km: ${gap.toFixed(2)}`);
    });
  }
  assert.deepEqual(odd, []); assert.ok(seen > 2000 && on / seen < .05, `${on} of ${seen} spots`);
});

test('light rail never hides a railroad it runs with, as Muni does with BART on Market Street', () => {
  let seen = 0, on = 0;
  for (const a of map.lines.filter(l => ['muni', 'vta'].includes(l.sys.key))) for (const b of map.lines.filter(l => rail.has(l.sys.key))) {
    let run = 0;
    for (let d = 100; d < a.track.len; d += 100) {
      const p = at(a.track, d), [off, e] = nearest(b.track, p.p), f = facing(p, at(b.track, e)), side = drawnAt(a, d) - Math.sign(f) * drawnAt(b, e);
      run = off < 40 && Math.abs(f) > .9 ? run + 1 : 0; if (run < 8) continue; // together for more than 700 metres
      seen++; if (Math.abs(side) < .75) on++;
    }
  }
  assert.ok(seen > 200 && on / seen < .05, `${on} of ${seen} spots hidden`);
});

test('loading the railroads first and the rest later gives the same picture as loading all at once', () => {
  const S = load(); bundles(S.slice(0, 4));
  const later = bundles(S), flat = b => b.lines.map(l => [l.sys.key, l.id, l.pieces.map(p => p.side)]);
  assert.deepEqual(flat(later), flat(map)); assert.ok(later.lines.every(l => l.pieces.every(p => Math.abs(p.side) < 7)));
});

test('changes of side are gradual', () => {
  for (const l of map.lines) l.pieces.forEach((p, i) => {
    if (!i || p.branch !== l.pieces[i - 1].branch) return; const q = l.pieces[i - 1], c = q.coords.at(-1), before = at(measure(q.coords), 1e9), after = at(measure(p.coords), 0);
    if (facing(before, after) < -.9) assert.ok(Math.abs(p.side + q.side) < .02, `${l.id} turns back at ${c} without crossing its own track`);
    else assert.ok(Math.abs(p.side - q.side) < .11, `${l.id} jumps from ${q.side} to ${p.side} at ${c}`);
  });
});

test('every train rides on its own line, in both directions', () => {
  let n = 0; const off = [];
  for (const sys of all) for (const pat of sys.patterns) {
    const l = get(sys.key, line(sys, pat.route).id), run = { sys, pat, track: sys.tracks[pat.shape] };
    if (l.pieces.every(p => !p.side)) { assert.equal(map.side(run, 1000), 0); continue; }
    for (let d = 40; d < run.track.len; d += 370) {
      const p = at(run.track, d), [m, e] = nearest(l.track, p.p), f = facing(p, at(l.track, e)); if (m > 25 || Math.abs(f) < .9) continue;
      n++; const gap = Math.abs(map.side(run, d) - Math.sign(f) * drawnAt(l, e)); if (gap > .1) off.push(`${sys.key} ${l.id} ${pat.shape} at ${d}: ${gap.toFixed(2)}`);
    }
  }
  assert.deepEqual(off.slice(0, 5), []); assert.ok(n > 5000);
});

test('wherever a train goes its line is drawn, and on the branches too it rides on it', () => {
  let n = 0;
  for (const sys of all) {
    const far = { ferry: 230 }[sys.key] || 80, seen = new Set();
    for (const pat of sys.patterns) {
      const { id } = line(sys, pat.route), key = id + '/' + pat.shape; if (seen.has(key)) continue; seen.add(key);
      const l = get(sys.key, id), track = sys.tracks[pat.shape], run = { sys, pat, track }, side = l.pieces.filter(p => p.branch).map(p => [measure(p.coords), p.side]); let bare = 0;
      for (let d = 0; d < track.len; d += 50) {
        const p = at(track, d); if (nearest(l.track, p.p)[0] < far) { bare = 0; continue; }
        const [off, m, v, e] = side.map(([t, v]) => { const [o, e] = nearest(t, p.p); return [o, t, v, e]; }).sort((a, b) => a[0] - b[0])[0] || [1e9];
        bare = off < far ? 0 : bare + 50; assert.ok(bare < 300, `${sys.key} ${id} to ${sys.stations[pat.stops.at(-1)][0]} runs beside no line at ${d}`);
        if (off < 15 && e > 60 && e < m.len - 60) { n++; assert.ok(Math.abs(map.side(run, d) - v * Math.sign(facing(p, at(m, e)))) < .2, `${sys.key} ${id} ${pat.shape} at ${d}`); }
      }
    }
  }
  assert.ok(n > 1000, `${n}`); assert.ok(get('amtrak', 'Gold Runner').pieces.some(p => p.branch));
});

test('a train standing at the airport is on its line whichever way it faces', () => {
  const bart = all[0], sfo = bart.stations.findIndex(s => s[0] === 'SFO');
  for (const pat of bart.patterns) { const k = pat.stops.indexOf(sfo); if (k > 0 && k < pat.stops.length - 1) { const run = { sys: bart, pat, track: bart.tracks[pat.shape] }, a = map.side(run, pat.d[k] - 5), b = map.side(run, pat.d[k] + 5); assert.ok(Math.abs(a + b) < .05 && Math.abs(a) > .4); } }
});

test('systems that load later move nothing already drawn', () => {
  const fresh = () => core.map(s => ({ ...s })), few = bundles(fresh()), more = bundles([...fresh(), ...of('muni', 'vta', 'ferry')]), again = bundles(all);
  for (const l of few.lines) for (const m of [more, again]) assert.deepEqual(m.lines.find(x => x.sys.key === l.sys.key && x.id === l.id).pieces, l.pieces);
  const pat = core[0].patterns[2], run = { sys: core[0], pat, track: core[0].tracks[pat.shape] };
  for (let d = 0; d < run.track.len; d += 900) assert.equal(bundles(core).side(run, d), map.side(run, d));
  assert.equal(bundles([]).lines.length, 0); for (const s of all) assert.ok(bundles([s]).lines.length > 0); // whatever has loaded so far will do
});

test('a train of the railroads always runs on paint: its line is drawn near enough to be pulled onto, and a stretch drawn on its own begins and ends on the main line', () => {
  const far = [], open = [];
  for (const sys of core) {
    const seen = new Set();
    for (const pat of sys.patterns) {
      const l = get(sys.key, line(sys, pat.route).id), track = sys.tracks[pat.shape], key = l.id + '/' + pat.shape; if (seen.has(key)) continue; seen.add(key);
      for (let d = 0; d <= track.len; d += 50) { const off = Math.min(...l.tracks.map(t => nearest(t, at(track, d).p)[0])); if (off > 80) { far.push(`${sys.key} ${key} at ${d}: ${Math.round(off)} m`); break; } } // map/trains.js moves it all the way up to 80 m
    }
  }
  assert.deepEqual(far, []);
  for (const [key, id] of [['bart', 'Yellow'], ['amtrak', 'Capitol Corridor']]) { // past the airport without calling there; and the two ways around Benicia
    const l = get(key, id); assert.ok(l.tracks.length > 1, `${id} has a stretch of its own`);
    for (const t of l.tracks.slice(1)) for (const p of [t.line[0], t.line.at(-1)]) if (nearest(l.track, p)[0] > 1) open.push(`${id}: ${Math.round(nearest(l.track, p)[0])} m`);
  }
  assert.deepEqual(open, []);
});
