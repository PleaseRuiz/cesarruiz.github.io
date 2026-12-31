// The railroads as shapes for the map: lines, stations, names and a planned trip. Plain data in, GeoJSON out; nothing here touches the map.
import { line } from '../lib/look.js';
import { at, hav, nearest } from '../lib/geo.js';
import { GAP } from '../lib/bundles.js';

const LIGHT = { tram: 1, streetcar: 2, cable: 2 }; // 0 railroads, 1 light rail, 2 streetcars and cable cars: how strongly a line is drawn
const WALK = 250; // metres: stations of two systems this close are one place to change

// --- colors ----------------------------------------------------------------------------------------------------------------
export const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
/** A color between two others, f = 0 .. 1. */
export const mix = (a, b, f) => { const p = rgb(a), q = rgb(b); return '#' + p.map((x, i) => Math.round(x + (q[i] - x) * f).toString(16).padStart(2, '0')).join(''); };
/** A line color as it is drawn at night: the dark ones are lifted until they glow on dark ground, the light ones stay. */
export function lit(hex) {
  const c = rgb(hex).map(x => x / 255), bright = .21 * c[0] + .72 * c[1] + .07 * c[2], top = Math.max(...c);
  const k = bright < .42 ? Math.min(1 / top, 1 + (.42 - bright) * 2.6) : 1, up = c.map(x => x * k), now = .21 * up[0] + .72 * up[1] + .07 * up[2], white = Math.max(0, Math.min(.34, (.36 - now) * 1.1));
  return '#' + up.map(x => Math.round(255 * (x + (1 - x) * white)).toString(16).padStart(2, '0')).join('');
}
const shades = color => ({ day: color, night: lit(color), dimDay: mix(color, '#d9d5c3', .78), dimNight: mix(lit(color), '#16222e', .8) });

const feature = (type, coordinates, properties) => ({ type: 'Feature', properties, geometry: { type, coordinates } });
export const collection = features => ({ type: 'FeatureCollection', features });

// --- lines -----------------------------------------------------------------------------------------------------------------
/** Every drawn line, piece by piece, each with its place in its corridor (s, in gaps to the right). The railroads come last, so they lie on top. */
export function tracks(bundle, systems) {
  const top = [...systems].reverse(), rank = l => top.indexOf(l.sys);
  return collection(bundle.lines.filter(l => rank(l) >= 0).sort((a, b) => rank(a) - rank(b)).flatMap(l => {
    const props = { k: l.sys.key, id: l.id, w: LIGHT[l.kind] || 0, boat: l.kind === 'ferry' ? 1 : 0, ...shades(l.color) };
    return l.pieces.map(p => feature('LineString', p.coords, { ...props, s: p.side }));
  }));
}

// --- stations --------------------------------------------------------------------------------------------------------------
/**
 * Where a station's marker lies: as near as can be to where all of its trains stop, on their lines, turned across them, and wide enough for all of them.
 * low and high: places of the outermost lines, in gaps.
 */
function lay(bundle, sys) {
  const own = new Map(bundle.lines.filter(l => l.sys === sys).map(l => [l.id, l])), calls = sys.stations.map(() => []), often = new Map();
  for (const t of sys.trips) { const pat = sys.patterns[t[2]]; often.set(pat, (often.get(pat) || 0) + 1); }
  for (const [pat, trips] of often) {
    const { id } = line(sys, pat.route), l = own.get(id), track = sys.tracks[pat.shape]; if (!l) continue;
    pat.stops.forEach((i, k) => {
      const s = at(track, pat.d[k]), had = calls[i].find(c => c.l === l && hav(c.at, s.p) < 5 && c.e * s.e + c.n * s.n > .7); if (had) { had.trips += trips; return; }
      const [off, d] = nearest(l.track, s.p), on = off < 40;
      calls[i].push({ l, trips, at: s.p, p: on ? at(l.track, d).p : s.p, d: on ? d : NaN, e: s.e, n: s.n, side: bundle.side({ sys, pat, track }, pat.d[k]), light: LIGHT[l.kind] || 0 });
    });
  }
  return calls.map(all => {
    if (!all.length) return null; const mid = []; // and midway, where a line's two directions stop well apart
    for (const a of all) for (const b of all) if (a.l === b.l && a.d < b.d && a.e * b.e + a.n * b.n < -.7 && hav(a.p, b.p) > 60) { const { p } = at(a.l.track, (a.d + b.d) / 2); if (hav(p, a.p) < 150 && hav(p, b.p) < 150) mid.push({ ...a, p }); }
    const spots = [...mid, ...all], way = c => all.reduce((t, b) => t + b.trips * Math.min(250, hav(c.p, b.p)) ** 2, 0), a = spots.reduce((x, y) => way(y) < way(x) * .999 ? y : x), lines = [...new Set(all.map(c => c.l))]; let low = a.side, high = a.side;
    for (const l of lines) { // each at its stop nearest to the mark
      const b = spots.filter(c => c.l === l).reduce((x, y) => hav(a.p, y.p) < hav(a.p, x.p) ? y : x), turn = a.e * b.e + a.n * b.n; if (Math.abs(turn) < .7 || hav(a.p, b.p) > 60) continue; const s = turn < 0 ? -b.side : b.side; low = Math.min(low, s); high = Math.max(high, s);
    }
    return { p: a.p, turn: Math.atan2(a.e, a.n) * 180 / Math.PI, low, high, light: Math.min(...all.map(b => b.light)), lines: lines.length };
  });
}
const laid = new WeakMap(); // system -> its markers, for the lines they were made for: when another railroad arrives, all may move over

/** A station's name on the map. This one's own would be read as the city's. */
const called = (sys, s) => sys.key === 'caltrain' && s[0] === 'San Francisco' ? 'San Francisco Caltrain' : s[0];
/** All stations of the systems given: { sys, i, name, rank, p, turn, low, high, light, hub, lead }. hub: a place to change. lead: the one that carries the name for several at one place. */
export function stations(bundle, systems) {
  const list = systems.flatMap(sys => {
    if (laid.get(sys)?.lines !== bundle.lines) laid.set(sys, { lines: bundle.lines, marks: lay(bundle, sys) });
    return sys.stations.map((s, i) => ({ sys, i, name: called(sys, s), longer: called(sys, s) !== s[0], rank: s[4], ...(laid.get(sys).marks[i] || { p: [s[1], s[2]], turn: 0, low: 0, high: 0, light: 0, lines: 0 }) })).filter(s => s.lines);
  });
  const same = name => name.toLowerCase().replace(/\b(station|transit center|downtown|ferry terminal|terminal|bart|caltrain)\b|[^a-z0-9 &]/g, '').trim();
  const words = list.map(s => same(s.name)), order = list.map((_, i) => i).sort((a, b) => list[a].rank - list[b].rank || a - b);
  for (const i of order) {
    const s = list[i]; if (s.rank > 1) continue;
    for (const j of order) if (j !== i && list[j].sys !== s.sys && list[j].rank < 2 && Math.abs(list[j].p[1] - s.p[1]) < .004 && hav(list[j].p, s.p) < WALK) s.hub = true;
  }
  const led = [];
  for (const i of order) { // the first at a place carries the name
    const s = list[i], near = led.find(j => Math.abs(list[j].p[1] - s.p[1]) < .005 && (words[j] === words[i] || (words[i].length > 4 && words[j].includes(words[i]))) && hav(list[j].p, s.p) < 450);
    if (near !== undefined) continue; s.lead = true;
    s.twin = led.some(j => words[j] === words[i] && hav(list[j].p, s.p) < 2000); led.push(i); // a railroad's and a ferry's station of one name, some way apart
  }
  return list;
}

const across = (n = 0) => Math.round(n * 5) / 5; // widths of markers come in fifths of a gap
const markerName = s => 'mark-' + across(s.high - s.low);
/** The markers themselves. */
export function markers(list) {
  return collection(list.map(s => feature('Point', s.p, {
    k: s.sys.key, i: s.i, rank: s.rank, icon: markerName(s), turn: s.turn, off: (s.low + s.high) / 2 * MARK,
    size: (s.light ? .74 : 1) * (s.hub ? 1.22 : s.rank === 0 ? 1.1 : s.rank === 2 ? .5 : 1), boat: s.sys.key === 'ferry' ? 1 : 0, light: s.light ? 1 : 0,
  })));
}

/** Pixels in a gap when a marker is shown at size 1, as it is at zoom 16. */
export const MARK = GAP[GAP.length - 1][1];
/**
 * A marker's shape, a rounded bar `wide` gaps longer than it is thick, as a distance field: MapLibre can then color it and draw its ring sharply at any size.
 * Values: three quarters at the edge, an eighth more or less for every pixel inwards or outwards.
 */
export function marker(wide, ratio = 2) {
  const r = .72 * MARK, half = wide * MARK / 2, pad = 6, w = Math.ceil((2 * (half + r + pad)) * ratio), h = Math.ceil(2 * (r + pad) * ratio), data = new Uint8ClampedArray(4 * w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = Math.abs((x + .5 - w / 2) / ratio), py = (y + .5 - h / 2) / ratio, d = r - Math.hypot(Math.max(0, px - half), py);
    data[4 * (y * w + x) + 3] = 255 * (.75 + d / 8);
  }
  return { width: w, height: h, data };
}

// --- names -----------------------------------------------------------------------------------------------------------------
/** Station names. ways: 1 where the track runs more or less north and south, so that names stand beside it. */
export function names(list) {
  return collection(list.flatMap(s => {
    if (!s.lead) return []; const wide = s.high - s.low, ns = Math.abs(Math.cos(s.turn * Math.PI / 180)) > .62;
    return feature('Point', s.p, { k: s.sys.key, i: s.i, name: s.name, rank: s.rank, light: s.light ? 1 : 0, ns: ns ? 1 : 0, wide: wide > 2.2 ? 2 : wide > .9 ? 1 : 0, sort: s.rank * 10 + (s.hub ? 0 : 2) + (s.light ? 3 : 0) + (s.sys.key === 'ferry' ? 4 : 0), from: s.rank === 2 ? 15 : s.longer ? 11 : s.twin ? 13 : s.light ? (s.rank ? 12 : 10) : s.rank ? 10 : s.sys.key === 'ferry' ? 9 : 0 });
  }));
}

/** Names of towns, waters and heights, without the towns and islands that a shown station already names. */
export function places(list, shown) {
  const named = new Map(shown.filter(s => s.lead && s.rank < 2 && !s.light).map(s => [s.name.replace(/ (Downtown|Diridon)$/, ''), s]));
  return collection(list.flatMap(({ name, p, kind, rank, side = 'center' }) => {
    const s = (kind === 'town' || kind === 'island') && named.get(name), same = s && hav(s.p, p) < 6000; if (same && (s.rank === 0 || kind === 'island')) return [];
    const [from, to] = kind === 'town' ? [[0, 12.5], [9, 13], [10, 13], [11, 14]][rank] : [[0, 24], [9, 24], [10, 24], [12, 24]][rank];
    return [feature('Point', p, { name, kind, rank, side, from, to: same ? Math.min(to, 10) : to })];
  }));
}

// --- a planned trip --------------------------------------------------------------------------------------------------------
/** The part of a run between two stops, cut into pieces wherever its place beside other lines changes. */
function ridden(bundle, { run, from, to }) {
  const { track, pat } = run, a = Math.min(pat.d[from], pat.d[to]), b = Math.max(pat.d[from], pat.d[to]), out = []; let coords = [at(track, a).p], side = bundle.side(run, a), i = at(track, a).i + 1;
  const cut = d => { const s = Math.round(bundle.side(run, d) * 20) / 20; if (Math.abs(s - side) > .04) { const p = at(track, d).p; coords.push(p); out.push({ coords, side }); coords = [p]; side = s; } };
  for (let d = a + 40; d < b; d += 40) { while (track.cum[i] < d) coords.push(track.line[i++]); cut(d); }
  while (i < track.cum.length && track.cum[i] < b) coords.push(track.line[i++]);
  coords.push(at(track, b).p); out.push({ coords, side }); return out;
}

/** A journey from lib/planner.js as shapes: rides, walks, and the places where one gets on or off. */
export function route(bundle, journey) {
  const lines = [], ends = [], legs = journey?.legs || [];
  const stop = (leg, k) => { const { sys, pat } = leg.run, s = sys.stations[pat.stops[k]], q = at(leg.run.track, pat.d[k]); return { name: called(sys, s), p: q.p }; };
  for (const leg of legs) {
    if (leg.kind === 'ride') { const l = line(leg.run.sys, leg.run.pat.route); for (const { coords, side } of ridden(bundle, leg)) lines.push(feature('LineString', coords, { ride: 1, s: side, day: l.color, night: lit(l.color) })); ends.push(stop(leg, leg.from), stop(leg, leg.to)); }
    else { if (leg.metres > 30) lines.push(feature('LineString', [leg.from.p, leg.to.p], { ride: 0, s: 0 })); ends.push(leg.from, leg.to); }
  }
  const kept = ends.filter((e, i) => e && !ends.slice(0, i).some(x => hav(x.p, e.p) < 150));
  const last = ends[ends.length - 1];
  return { lines: collection(lines), ends: collection(kept.map(e => feature('Point', e.p, { name: e.name || '', end: e === ends[0] || hav(e.p, last.p) < 150 ? 1 : 0 }))) };
}

/** Lines in steps of zoom for MapLibre: pixels at each whole zoom, times a factor taken from the feature. */
export const byZoom = (stops, times) => ['interpolate', ['linear'], ['zoom'], ...stops.flatMap(([z, v]) => [z, times ? ['*', v, times] : v])];
export const beside = byZoom(GAP, ['get', 's']);
