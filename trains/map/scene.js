// The map itself: a relief model of the Bay with the railroads laid on it, by day and by night.
import { packs } from './packs.js';
import { json } from '../lib/get.js';
import { tracks, stations, markers, marker, names, places, route, collection, rgb, mix, byZoom, beside, MARK } from './network.js';
import { GAP } from '../lib/bundles.js';

const RISE = 1.4;                                                  // how much taller than life the hills are
const BOX = [-123.5, 36.6, -120.9, 39.05], ZOOM = [7.2, 19.2];     // where the middle of the view may go
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), EMPTY = collection([]);

// --- fonts -----------------------------------------------------------------------------------------------------------------
/** MapLibre draws the letters itself, from fonts named by family and weight in one word. They have to be ready before the first name is drawn. */
const fonts = () => Promise.all([['Barlow Medium', 500], ['Barlow SemiBold', 600]].map(async ([family, weight]) => {
  const face = new FontFace(family, `url(${new URL(`../vendor/fonts/barlow-latin-${weight}-normal.woff2`, import.meta.url)})`, { weight: String(weight) });
  document.fonts.add(face); await document.fonts.load(`${weight} 48px "${family}"`, 'Aa');
}));

// --- colors by the hour ----------------------------------------------------------------------------------------------------
/** The value at m between day (0) and night (1); three values have dusk in the middle. flip: names and markers change over at once, because halfway they could not be read. */
const flip = (day, night) => m => m < .5 ? day : night;
function shade(v, m) {
  if (typeof v === 'function') return v(m);
  if (v.length === 2) m **= 1.5; // the land keeps its daylight a little longer than the sky
  const n = v.length - 1, i = Math.min(n - 1, Math.floor(m * n)), f = m * n - i;
  return typeof v[0] === 'number' ? v[i] + (v[i + 1] - v[i]) * f : mix(v[i], v[i + 1], f);
}
const SKY = { 'sky-color': ['#6fa9d2', '#566a9a', '#050b16'], 'horizon-color': ['#dbe9ee', '#f4b27c', '#1c3a57'], 'fog-color': ['#dbe7e9', '#dba488', '#0d1d2e'], 'sky-horizon-blend': [.7, .85, .75], 'horizon-fog-blend': [.6, .7, .6], 'fog-ground-blend': [.62, .5, .5] };
const SUN = { color: ['#fffaf0', '#ffd9b4', '#c3ccd8'], intensity: [.34, .42, .24] };
/** The sky at the horizon, each part 0 to 1: what is far away takes its color. */
export const air = m => rgb(shade(SKY['horizon-color'], m)).map(x => x / 255);
const all = (table, m) => Object.fromEntries(Object.entries(table).map(([k, v]) => [k, shade(v, m)]));
const sunlight = m => ({ anchor: 'map', position: [1.3, 315, 48], ...all(SUN, m) }); // from the northwest, like the painted hills

// --- the layers, bottom to top ---------------------------------------------------------------------------------------------
const WIDTH = [[7, 1.5], [10, 2.5], [13, 4.4], [14, 4.4], [15, 3.6], [18, 3.6]], SLIM = [[8, .5], [10, .9], [11, 1.7], [13, 2.7], [18, 2.6]], FINE = [[8, .35], [10, .5], [11, .9], [13, 1.7], [18, 2]];
/** Widths of lines in pixels: railroads, light rail, streetcars. more: pixels added on both sides together, by zoom; less: the share of it that light rail gets. */
const wide = (more, less = 1) => ['interpolate', ['linear'], ['zoom'], ...[7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18].flatMap(z => {
  const [a, b, c] = [WIDTH, SLIM, FINE].map((t, i) => { const w = at(t, z); return w ? w + at(more, z) * (i ? less : 1) : 0; }); return [z, ['match', ['get', 'w'], 1, b, 2, c, a]];
})];
function at(table, z) { let i = 1; while (i < table.length - 1 && z > table[i][0]) i++; const [a, p] = table[i - 1], [b, q] = table[i]; return p + (q - p) * clamp((z - a) / (b - a), 0, 1); }
const round = { 'line-join': 'round', 'line-cap': 'round' };
const near = ['>=', ['zoom'], ['get', 'from']];

/** hue: paint that follows the hour, as [day, night] or [day, dusk, night] or a function of the hour. */
const ground = [
  { id: 'd-park', source: 'detail', 'source-layer': 'park', type: 'fill', minzoom: 10, paint: { 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0, 12, ['match', ['get', 'kind'], 'reserve', .16, .5], 14, ['match', ['get', 'kind'], 'reserve', .3, .72]] }, hue: { 'fill-color': ['#bfd3a0', '#0e211f'] } },
  { id: 'd-air', source: 'detail', 'source-layer': 'air', type: 'fill', minzoom: 11, paint: { 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 11, .3, 13, ['match', ['get', 'kind'], 'runway', 1, .6]] }, hue: { 'fill-color': ['#cfccc2', '#1d2836'] } },
  { id: 'd-water', source: 'detail', 'source-layer': 'water', type: 'fill', minzoom: 10, paint: { 'fill-opacity': byZoom([[10, 0], [11.5, 1]]) }, hue: { 'fill-color': ['#4698b5', '#081420'] } },
  { id: 'd-shore', source: 'detail', 'source-layer': 'water', type: 'line', minzoom: 11, paint: { 'line-width': byZoom([[11, .5], [14, 1.2], [17, 2.4]]), 'line-opacity': byZoom([[11, 0], [12.5, .7]]) }, hue: { 'line-color': ['#d9ecec', '#21405a'] } },
  { id: 'd-pier', source: 'detail', 'source-layer': 'pier', type: 'fill', minzoom: 12, hue: { 'fill-color': ['#ded8c8', '#18232f'] } },
  ...[['small', [6], [[13, .3], [15, 2], [17.5, 9]], 13], ['middle', [3, 4, 5], [[10, .3], [13, 1.3], [15, 3.4], [17.5, 14]], 10], ['main', [1, 2], [[10, .7], [13, 2], [15, 4.6], [17.5, 18]], 10]].map(([id, c, w, minzoom]) => (
    { id: 'd-road-' + id, source: 'detail', 'source-layer': 'road', type: 'line', minzoom, filter: ['in', ['get', 'c'], ['literal', c]], layout: round, paint: { 'line-width': byZoom(w), 'line-opacity': byZoom([[minzoom, 0], [minzoom + 1.2, id === 'small' ? .75 : .85]]) }, hue: { 'line-color': id === 'main' ? ['#fffaf0', '#6d5536'] : ['#fffdf6', id === 'middle' ? '#4e4334' : '#2d3036'] } })),
  { id: 'd-rail', source: 'detail', 'source-layer': 'rail', type: 'line', minzoom: 12, paint: { 'line-width': byZoom([[12, .5], [15, 1], [17, 1.6]]), 'line-opacity': .8 }, hue: { 'line-color': ['#a39d8f', '#3a4552'] } },
];
const TOWER = 55; // metres. From here up a building belongs to the skyline: seen clearly from afar, drawn as much too tall there as the landmarks (rise() in landmarks.js), and lit at night
const buildings = [['d-building', false, false, ['#f4eee1', '#cbbdb4', '#28333d']], ['d-building-lit', false, true, ['#f7f2e7', '#eac48c', '#b87c3e']], ['d-tower', true, false, ['#cfd9dc', '#a1959d', '#3d5570']], ['d-tower-lit', true, true, ['#e6eae8', '#efc083', '#dda45e']]].map(([id, tower, lit, color]) => {
  const grow = byZoom.bind(null, tower ? [[11.5, 0], [12, 1.23], [12.5, 1.06], [13, 1]] : [[12, 0], [13, .5], [14, 1]]);
  return {
    id, source: 'detail', 'source-layer': 'building', type: 'fill-extrusion', minzoom: tower ? 11.5 : 12.2, filter: ['all', [lit ? '==' : '!=', ['get', 'w'], 1], tower ? ['>=', ['get', 'h'], TOWER] : ['all', ['<', ['get', 'h'], TOWER], ['>=', ['get', 'h'], ['step', ['zoom'], 24, 13, 15, 14, 9, 15, 0]]]], // low houses only close up: from afar they would speckle the lines
    hue: { 'fill-extrusion-color': color },
    paint: { 'fill-extrusion-height': grow(['get', 'h']), 'fill-extrusion-base': grow(['coalesce', ['get', 'b'], 0]), 'fill-extrusion-opacity': byZoom(tower ? [[11.5, 0], [12.3, .7], [14, .66], [15, .6]] : [[12.2, 0], [12.9, .4], [14.3, .42], [15.3, .6]]), 'fill-extrusion-vertical-gradient': true },
  };
});
const land = ['==', ['get', 'boat'], 0], sizes = byZoom(GAP.map(([z, g]) => [z, g / MARK]), ['get', 'size']);
const railroads = [
  { id: 'ferries', source: 'tracks', type: 'line', filter: ['==', ['get', 'boat'], 1], layout: { 'line-join': 'round' }, paint: { 'line-width': byZoom([[8, .8], [12, 1.4], [16, 2]]), 'line-dasharray': [4, 3] }, hue: { 'line-color': ['#e6f3f5', '#4f9aa6'], 'line-opacity': [.75, .7] } },
  { id: 'casing', source: 'tracks', type: 'line', filter: land, layout: round, paint: { 'line-offset': beside, 'line-width': wide([[7, .7], [10, 1.3], [13, 2], [16, 2]], .5), 'line-opacity': byZoom([[14.5, 1], [15.5, ['match', ['get', 'w'], [1, 2], 0, 1]]]) }, hue: { 'line-color': ['#2b3b3f', '#04090f'] } },
  { id: 'tracks', source: 'tracks', type: 'line', filter: land, layout: round, paint: { 'line-offset': beside, 'line-width': wide([[7, 0], [8, 0]]), 'line-color': ['get', 'day'] }, hue: { 'line-opacity': m => m > .99 ? 0 : 1 } },
  { id: 'tracks-night', source: 'tracks', type: 'line', filter: land, layout: round, paint: { 'line-offset': beside, 'line-width': wide([[7, 0], [8, 0]]), 'line-color': ['get', 'night'] }, hue: { 'line-opacity': [0, 1] } },
  { id: 'route-edge', source: 'route', type: 'line', filter: ['==', ['get', 'ride'], 1], layout: round, paint: { 'line-offset': beside, 'line-width': byZoom([[7, 6.4], [10, 8.6], [13, 11.5], [17, 12]]) }, hue: { 'line-color': ['#ffffff', '#dfeaf0'] } },
  { id: 'route', source: 'route', type: 'line', filter: ['==', ['get', 'ride'], 1], layout: round, paint: { 'line-offset': beside, 'line-width': byZoom([[7, 3.6], [10, 5.2], [13, 7.4], [17, 7.6]]) }, hue: { 'line-color': flip(['get', 'day'], ['get', 'night']) } },
  { id: 'route-walk', source: 'route', type: 'line', filter: ['==', ['get', 'ride'], 0], layout: round, paint: { 'line-width': byZoom([[8, 2.4], [13, 4], [17, 6]]), 'line-dasharray': [0, 1.9] }, hue: { 'line-color': ['#14282f', '#ffffff'] } },
];
/** Markers stand over the buildings: downtown they would be lost among them. */
const stops = [
  { id: 'stations', source: 'stations', type: 'symbol', filter: ['>=', ['zoom'], ['case', ['==', ['get', 'rank'], 2], 13, ['==', ['get', 'light'], 1], 11, ['==', ['get', 'boat'], 1], 9, 0]],
    layout: { 'icon-image': ['get', 'icon'], 'icon-size': sizes, 'icon-offset': ['interpolate', ['linear'], ['get', 'off'], -99, ['literal', [-99, 0]], 99, ['literal', [99, 0]]], 'icon-rotate': ['get', 'turn'], 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-padding': 0, 'symbol-sort-key': ['-', 3, ['get', 'rank']] },
    paint: { 'icon-halo-width': byZoom([[7, .9], [10, 1.3], [13, 1.9], [16, 2.6]], ['case', ['==', ['get', 'rank'], 2], .6, 1]) }, hue: { 'icon-color': flip('#ffffff', '#0b1521'), 'icon-halo-color': flip('#1c2b30', '#e4edf2') } },
];
/** What has been picked, drawn over the buildings so that it is never hidden. */
const chosen = [
  { id: 'ends', source: 'ends', type: 'circle', paint: { 'circle-pitch-alignment': 'map', 'circle-radius': ['match', ['get', 'end'], 1, 7, 5], 'circle-stroke-width': 3 }, hue: { 'circle-color': ['#ffffff', '#0b1521'], 'circle-stroke-color': ['#14282f', '#ffffff'] } },
  ...[['mark-edge', 0, 8, ['#ffffff', '#050b14']], ['mark', 2, 4, ['#0a6f8f', '#7fd3ee']]].map(([id, more, width, color]) => (
    { id, source: 'mark', type: 'circle', paint: { 'circle-pitch-alignment': 'map', 'circle-opacity': 0, 'circle-radius': byZoom([[8, 9 + more], [13, 13 + more], [16, 19 + more]]), 'circle-stroke-width': width }, hue: { 'circle-stroke-color': color } })),
];

const DAYHALO = '#f6f1e4', NIGHTHALO = '#050b14';
/** Where a name may stand around its station: beside a track that runs up the screen, above or below one that runs across it. */
const around = (d, beside) => { const s = d * .74, a = { left: [d, 0], right: [-d, 0], bottom: [0, -d], top: [0, d], 'bottom-left': [s, -s], 'top-left': [s, s], 'bottom-right': [-s, -s], 'top-right': [-s, s] };
  return ['literal', (beside ? ['left', 'right', 'bottom-left', 'top-left', 'bottom-right', 'top-right'] : ['bottom', 'top', 'bottom-left', 'top-left', 'bottom-right', 'top-right', 'left', 'right']).flatMap(k => [k, a[k]])]; };
const anchors = turned => ['match', ['+', ['*', 3, ['get', 'ns']], ['get', 'wide']], ...[0, 1, 2, 3, 4].flatMap(n => [n, around([.75, 1, 1.45][n % 3], n > 2 !== turned)]), around(1.45, !turned)];
const words = { 'text-field': ['get', 'name'], 'text-font': ['literal', ['Barlow SemiBold']], 'text-max-width': 8, 'text-line-height': 1.1, 'text-padding': 3 };
const labels = [
  { id: 'names-water', source: 'places', type: 'symbol', filter: ['all', ['==', ['get', 'kind'], 'water'], near, ['<', ['zoom'], ['get', 'to']]], layout: { ...words, 'text-font': ['literal', ['Barlow Medium']], 'text-letter-spacing': .14, 'text-max-width': 7, 'text-size': byZoom([[7, 12], [12, 16]]), 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-halo-width': .8 }, hue: { 'text-color': flip('#e9f6f9', '#a9d0e6'), 'text-halo-color': flip('#2f7f9c', '#050d17') } },
  { id: 'names-place', source: 'places', type: 'symbol', filter: ['all', ['!=', ['get', 'kind'], 'water'], near, ['<', ['zoom'], ['get', 'to']]],
    layout: { ...words, 'text-font': ['literal', ['Barlow Medium']], 'text-anchor': ['get', 'side'], 'text-justify': 'auto', 'text-max-width': ['case', ['==', ['get', 'side'], 'center'], 8, 5], 'text-letter-spacing': ['case', ['==', ['get', 'kind'], 'town'], .04, .1], 'text-size': ['interpolate', ['linear'], ['zoom'], 7, ['match', ['get', 'rank'], 0, 12, 11], 9.5, ['match', ['get', 'rank'], 0, 13.5, 1, 13, 12], 12, ['match', ['get', 'rank'], 0, 19, 1, 15, 13]], 'symbol-sort-key': ['get', 'rank'] },
    paint: { 'text-halo-width': 1.2 }, hue: { 'text-color': flip('#4a5244', '#abbcc9'), 'text-halo-color': flip(DAYHALO, NIGHTHALO) } },
  { id: 'names-station', source: 'names', type: 'symbol', filter: near,
    layout: { ...words, 'text-font': ['case', ['==', ['get', 'rank'], 2], ['literal', ['Barlow Medium']], ['literal', ['Barlow SemiBold']]], 'text-variable-anchor-offset': anchors(false), 'text-justify': 'auto', 'symbol-sort-key': ['get', 'sort'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 8, ['match', ['get', 'rank'], 0, 12.5, 11], 12, ['match', ['get', 'rank'], 0, 14.5, 12.5], 16, ['match', ['get', 'rank'], 0, 17, 1, 15.5, 13]] },
    paint: { 'text-halo-width': 1.6, 'text-halo-blur': .3 }, hue: { 'text-color': flip('#14282f', '#f0f5f8'), 'text-halo-color': flip('#fbf8ef', NIGHTHALO) } },
  { id: 'names-mark', source: 'ends', type: 'symbol', layout: { ...words, 'text-variable-anchor-offset': around(1.1, true), 'text-justify': 'auto', 'text-size': 16, 'symbol-sort-key': ['-', 1, ['get', 'end']] }, paint: { 'text-halo-width': 2.2 }, hue: { 'text-color': flip('#14282f', '#ffffff'), 'text-halo-color': flip('#ffffff', NIGHTHALO) } },
];

// --- room for the landmarks --------------------------------------------------------------------------------------------------
/** A tile of buildings (Mapbox vector tile) without the blocks that stand where a landmark has its own model. spots: [x, y, radius] in tile units. */
export function cleared(bytes, spots) {
  const next = o => { let v = 0, k = 1, c; do { c = o.b[o.i++]; v += (c & 127) * k; k *= 128; } while (c > 127); return v; }, put = (out, v) => { while (v > 127) { out.push(v % 128 | 128); v = Math.floor(v / 128); } out.push(v); };
  /** Goes through the fields of a message; change(field, bytes) gives back other bytes, or null to leave the field out. */
  const edit = (b, change) => {
    const out = [], o = { b, i: 0 };
    while (o.i < b.length) {
      const from = o.i, tag = next(o), kind = tag & 7; let part = null;
      if (kind === 2) { const n = next(o); part = b.subarray(o.i, o.i += n); const to = change(tag >> 3, part); if (to === null) continue; if (to !== part) { put(out, tag); put(out, to.length); for (const x of to) out.push(x); continue; } } else if (kind === 0) next(o); else o.i += kind === 1 ? 8 : 4;
      for (let i = from; i < o.i; i++) out.push(b[i]);
    }
    return out;
  };
  const sign = v => v & 1 ? -(v + 1) / 2 : v / 2, fold = v => v < 0 ? -2 * v - 1 : 2 * v;
  function shapes(b) { // the outlines of one feature: whole polygons, holes included, go or stay
    const o = { b, i: 0 }, rings = []; let x = 0, y = 0, kept = true, turn = 0;
    while (o.i < b.length) { const c = next(o), n = c >> 3; if ((c & 7) === 1) rings.push([]); if ((c & 7) < 3) for (let i = 0; i < n; i++) rings[rings.length - 1].push([x += sign(next(o)), y += sign(next(o))]); }
    const stay = rings.filter(r => {
      const area = r.reduce((sum, p, i) => { const q = r[(i + 1) % r.length]; return sum + p[0] * q[1] - q[0] * p[1]; }, 0), xs = r.map(p => p[0]), ys = r.map(p => p[1]); turn ||= Math.sign(area);
      if (Math.sign(area) === turn) { // a long hall that only has its middle there stays
        const w = Math.min(...xs), e = Math.max(...xs), n = Math.min(...ys), s = Math.max(...ys); kept = !spots.some(([a, b, m]) => Math.hypot((w + e) / 2 - a, (n + s) / 2 - b) < m && Math.max(e - w, s - n) < 3 * m);
      }
      return kept;
    });
    if (stay.length === rings.length) return b; if (!stay.length) return null;
    const out = []; x = y = 0;
    for (const r of stay) { r.forEach((p, i) => { if (!i) put(out, 9); else if (i === 1) put(out, (r.length - 1) * 8 + 2); put(out, fold(p[0] - x)); put(out, fold(p[1] - y)); [x, y] = p; }); put(out, 15); }
    return out;
  }
  const building = layer => { let is = false; edit(layer, (f, b) => { if (f === 1) is = new TextDecoder().decode(b) === 'building'; return b; }); return is; };
  return new Uint8Array(edit(bytes, (f, layer) => f === 3 && building(layer) ? edit(layer, (g, feature) => {
    if (g !== 2) return feature; let gone = false, same = true; const to = edit(feature, (h, b) => { if (h !== 4) return b; const now = shapes(b); if (now === null) gone = true; if (now !== b) same = false; return now; }); return gone ? null : same ? feature : to;
  }) : layer)).buffer;
}
/** Teaches MapLibre the address city://: detail tiles with those places cleared. */
function clearing(index, clear) {
  const X = lon => (lon + 180) / 360, Y = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2;
  maplibregl.addProtocol('city', async ({ url }) => {
    const [z, x, y] = url.slice(7).split('/').map(Number), n = 2 ** z; let data = await index.tile('detail', z, x, y); if (!data) return { data: new ArrayBuffer(0) };
    if (index.detail.gzip) data = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const spots = clear.map(([lon, lat, m]) => [(X(lon) * n - x) * 4096, (Y(lat) * n - y) * 4096, m * 4096 * n / (40075016.7 * Math.cos(lat * Math.PI / 180))]).filter(([a, b, r]) => a > -r - 400 && a < 4496 + r && b > -r - 400 && b < 4496 + r);
    return { data: spots.length ? cleared(new Uint8Array(data), spots) : data };
  });
}

// --- the scene -------------------------------------------------------------------------------------------------------------
// What the opening view has to hold: the Bay from San Rafael and Antioch to San Jose and the ocean. The lines to Sonoma, Sacramento and Gilroy run off its edges.
const REACH = [[-122.6, 38.1], [-121.8, 38.03], [-121.8, 37.25], [-122.56, 37.76], [-122.5, 37.45]];
const TALL = [[-122.6, 38.02], [-121.94, 37.92], [-121.76, 37.225], [-122.62, 37.765]]; // on a phone, narrower, with room for the names of San Francisco and Walnut Creek
const FLAT = [[-122.75, 38.46], [-121.76, 38.02], [-121.75, 37.2], [-122.56, 37.76], [-122.5, 37.45]]; // on a phone held sideways

/** dark: 0 day to 1 night, as it is now; missed(): some picture of the land did not arrive. */
export async function makeScene(container, { base = 'scenery/', still = false, narrow = false, terrain = true, dark = 0, missed = () => {} } = {}) {
  const table = name => json(base + name, { idle: 10, waits: [1] }).catch(() => []);
  const [index, towns, clear] = await Promise.all([packs(maplibregl, base).catch(() => { missed(); return {}; }), table('places.json'), table('clear.json'), Promise.race([fonts().catch(() => {}), new Promise(r => setTimeout(r, 4000))])]);
  const sources = { tracks: { type: 'geojson', data: EMPTY, maxzoom: 15, tolerance: .15 } };
  for (const id of ['stations', 'names', 'places', 'route', 'ends', 'mark']) sources[id] = { type: 'geojson', data: EMPTY, maxzoom: 14 };
  for (const id of ['relief', 'night', 'dem', 'detail']) if (index[id]) { const { type, tileSize, minzoom, maxzoom, bounds, encoding } = index[id]; sources[id] = { type, tiles: [`bay://${id}/{z}/{x}/{y}`], minzoom, maxzoom, bounds, ...(type !== 'vector' && { tileSize }), ...(encoding && { encoding }) }; }
  if (sources.detail && clear.length) { clearing(index, clear); sources.detail.tiles = ['city://{z}/{x}/{y}']; }
  const layers = [
    { id: 'sea', type: 'background', hue: { 'background-color': ['#4698b5', '#081420'] } },
    { id: 'relief', source: 'relief', type: 'raster', layout: { visibility: dark > .99 && index.night ? 'none' : 'visible' }, paint: { 'raster-fade-duration': still ? 0 : 200 } },
    { id: 'night', source: 'night', type: 'raster', layout: { visibility: dark > .01 ? 'visible' : 'none' }, paint: { 'raster-fade-duration': 0, 'raster-brightness-max': byZoom([[10, 1], [11, .86], [12, .55], [13, .3], [15, .2]]), 'raster-saturation': byZoom([[11.5, 0], [13.5, -.7]]) }, hue: { 'raster-opacity': [0, 1] } },
    { id: 'moon', type: 'background', minzoom: 11, hue: { 'background-color': ['#173049', '#173049'], 'background-opacity': m => byZoom([[11, 0], [13.5, m * .4]]) } }, // close up the dimmed night picture alone would be black
    ...ground, ...railroads, ...buildings, ...stops, ...chosen, ...labels,
  ].filter(l => !l.source || sources[l.source]);
  const hues = layers.flatMap(({ id, hue = {} }) => Object.entries(hue).map(([prop, v]) => [id, prop, v]));
  const hilly = !!sources.dem;
  let hour = dark, level = terrain ? 2 : 1, bundle = null, systems = [], shown = null, list = [], dimmed = false;

  const map = new maplibregl.Map({
    container, attributionControl: false, center: [-122.25, 37.8], zoom: 8.6, pitch: 50, bearing: 0, minZoom: ZOOM[0], maxZoom: ZOOM[1], maxPitch: 78, renderWorldCopies: false, fadeDuration: still ? 0 : 200,
    pixelRatio: Math.min(devicePixelRatio || 1, 2), canvasContextAttributes: { antialias: true },
    transformConstrain: (p, z) => ({ center: new maplibregl.LngLat(clamp(p.lng, BOX[0], BOX[2]), clamp(p.lat, BOX[1], BOX[3])), zoom: clamp(z ?? 0, ...ZOOM) }),
    style: { version: 8, sources, transition: { duration: 0, delay: 0 }, sky: { ...all(SKY, dark), 'atmosphere-blend': 0 }, light: sunlight(dark), ...(terrain && hilly && { terrain: { source: 'dem', exaggeration: RISE } }),
      layers: layers.map(({ hue, ...l }) => ({ ...l, paint: { ...l.paint, ...all(hue || {}, dark) } })) },
  });
  await new Promise(r => map.once('style.load', r));
  map.on('styleimagemissing', e => { const n = /^mark-([\d.]+)$/.exec(e.id); if (n) map.addImage(e.id, marker(+n[1]), { sdf: true, pixelRatio: 2 }); }); // station markers, made when first asked for
  map.on('error', e => { if (e.sourceId || e.tile) missed(); else console.error(e.error); }); // a picture that does not arrive leaves the coarser one in its place, if there is one

  // Lines on hills are painted into pictures of the ground, which MapLibre keeps while the zoom changes: the lines would then stand beside their trains. Paint them afresh every so often, though not at every step of a fast flight, when nobody could tell and the phone has enough to do.
  let painted = 0, last = 0;
  const repaint = () => { painted = map.getZoom(); last = performance.now(); if (map.terrain) { map.terrain.tileManager.freeRtt(); map.triggerRepaint(); } };
  let rest = 0; // while the camera rides along with a train every picture ends a zoom, so the last touch waits for a pause
  map.on('zoom', () => { if (Math.abs(map.getZoom() - painted) > .08 && performance.now() - last > 100) repaint(); });
  map.on('zoomend', () => { clearTimeout(rest); rest = setTimeout(() => { if (Math.abs(map.getZoom() - painted) > .004) repaint(); }, 100); });
  // At night the relief is not drawn and not fetched. At dusk it stays until the night picture has arrived, and once it is gone it does not come back while that picture loads somewhere else.
  const cover = () => { if (map.getLayer('relief') && map.getLayer('night')) { const hidden = map.getLayoutProperty('relief', 'visibility') === 'none', hide = hour > .99 && (hidden || map.isSourceLoaded('night')); if (hidden !== hide) map.setLayoutProperty('relief', 'visibility', hide ? 'none' : 'visible'); } };
  map.on('sourcedata', e => { if (e.sourceId === 'night' && hour > .99) cover(); });
  let turned = false;
  map.on('rotateend', () => { const t = Math.abs(Math.sin(map.getBearing() * Math.PI / 180)) > .75; if (t !== turned) { turned = t; map.setLayoutProperty('names-station', 'text-variable-anchor-offset', anchors(t)); } });

  // While the graphics card is away MapLibre has no layers to change. What is asked for then is remembered, and done in again().
  let gone = false; map.on('webglcontextlost', () => { gone = true; });
  const fill = (id, data) => { if (!gone) map.getSource(id)?.setData(data); };
  const on = () => systems.filter(s => !shown || shown.has(s.key));
  function lay() {
    const now = on(); list = bundle ? stations(bundle, now) : [];
    fill('tracks', bundle ? tracks(bundle, now) : EMPTY); fill('stations', markers(list)); fill('names', names(list)); fill('places', places(towns, list));
  }

  /** While a trip is shown everything else steps back. ends: the names the trip shows itself. */
  function focus(trip, ends = []) {
    if (gone) return;
    for (const [id, own, dim] of [['tracks', 'day', 'dimDay'], ['tracks-night', 'night', 'dimNight']]) map.setPaintProperty(id, 'line-color', ['get', trip ? dim : own]);
    map.setFilter('casing', trip ? ['all', land, false] : land); map.setPaintProperty('stations', 'icon-opacity', trip ? .35 : 1); map.setPaintProperty('names-station', 'text-opacity', trip ? .45 : 1);
    map.setFilter('names-station', ends.length ? ['all', near, ['!', ['in', ['get', 'name'], ['literal', ends]]]] : near);
  }

  const scene = {
    map,
    slots: { landmarks: ['d-building', 'ends'].find(id => map.getLayer(id)), trains: 'names-water' },
    draw(b, s) { bundle = b; systems = s; lay(); },
    show(keys) { shown = new Set(keys); lay(); },
    mood(m) {
      m = clamp(m, 0, 1); if (m === hour || (Math.abs(m - hour) < .02 && m > 0 && m < 1)) return; hour = m; if (gone) return;
      for (const [id, prop, v] of hues) map.setPaintProperty(id, prop, shade(v, m), { validate: false });
      if (map.getLayer('night')) { const v = m > .01 ? 'visible' : 'none'; if (map.getLayoutProperty('night', 'visibility') !== v) map.setLayoutProperty('night', 'visibility', v); cover(); }
      map.setSky({ ...all(SKY, m), 'atmosphere-blend': 0 }); map.setLight(sunlight(m));
    },
    /** station: { sys, i }; journey: from lib/planner.js. */
    mark({ station = null, journey = null } = {}) {
      const s = station && list.find(x => x.sys === station.sys && x.i === station.i), was = dimmed; dimmed = !!journey;
      const trip = journey && bundle ? route(bundle, journey) : { lines: EMPTY, ends: EMPTY };
      fill('route', trip.lines); fill('ends', trip.ends); fill('mark', s ? collection([{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: s.p } }]) : EMPTY);
      if (was || dimmed) focus(dimmed, trip.ends.features.map(f => f.properties.name));
    },
    hit(point) {
      const x = point.x ?? point[0], y = point.y ?? point[1], at = (id, r) => map.queryRenderedFeatures([[x - r, y - r], [x + r, y + r]], { layers: [id] }).map(({ properties: { k, i } }) => list.find(s => s.i === i && s.sys.key === k)).filter(Boolean);
      let best = null, least = 26;
      for (const s of new Set(at('stations', 24))) { const q = map.project(s.p), d = Math.hypot(q.x - x, q.y - y) + s.rank * 2; if (d < least) { least = d; best = s; } }
      best ||= at('names-station', 2)[0]; // a tap on its name counts too
      return best ? { sys: best.sys, i: best.i } : null;
    },
    height: p => map.terrain ? map.terrain.getElevationForLngLatZoom(maplibregl.LngLat.convert(p), map.transform.tileZoom) || 0 : 0,
    home({ duration = 1800, padding = map.getPadding() } = {}) {
      const { clientWidth: w, clientHeight: h } = map.getContainer(), small = narrow || w - (padding.left || 0) - (padding.right || 0) < 560, flat = small && w > 1.3 * h;
      const views = (flat ? [8, 16, 0, 24, -8, -16, -24, -32] : [-24, -20, -28, -16, -32, -36]).map(bearing => fit(map, flat ? FLAT : small ? TALL : REACH, { bearing, pitch: small ? 46 : 50, low: small && !flat ? 1 : .5 }, padding)); // the height a tall phone has to spare goes to the north, where SMART runs, not to the hills south of San Jose
      const view = { ...views.reduce((a, b) => b.zoom > a.zoom + .03 ? b : a), padding }; // turned so that the Bay runs up a tall picture and across a flat one, whichever way shows it largest
      if (duration && !still) map.flyTo({ ...view, duration, essential: true }); else map.jumpTo(view);
    },
    /** Brings all these places into view, between the panels. */
    see(points, { duration = 1600, padding = map.getPadding() } = {}) {
      const keep = map.getPadding(), view = fit(map, points, { bearing: map.getBearing(), pitch: Math.min(map.getPitch(), 50) }, padding, 14.5);
      const [x, y] = [(padding.left - padding.right - keep.left + keep.right) / 2, (padding.top - padding.bottom - keep.top + keep.bottom) / 2]; // the panels of the moment move the picture, not its middle for good
      if (duration && !still) map.flyTo({ ...view, offset: [x, y], duration, essential: true }); else map.easeTo({ ...view, offset: [x, y], duration: 0 });
    },
    quality(q) {
      if (q === level) return; level = q; if (gone) return;
      map.setTerrain(q === 2 && hilly ? { source: 'dem', exaggeration: RISE } : null);
      for (const { id } of buildings) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', q ? 'visible' : 'none');
    },
    /** The graphics card is back: everything once more, as it should be now. */
    again() { const m = hour, q = level; gone = false; hour = level = -1; dimmed = false; scene.mood(m); scene.quality(q); lay(); },
  };
  lay(); scene.home({ duration: 0 });
  return scene;
}

/** The middle and the zoom at which all the points given just fit between the panels, for a tilted and turned view. */
function fit(map, points, { pitch, bearing, low = .5 }, pad, most = ZOOM[1]) {
  const tr = map.transform.clone(), { width: w, height: h } = tr, box = [(pad.left || 0) + 24, (pad.top || 0) + 30, w - (pad.right || 0) - 24, h - (pad.bottom || 0) - 24];
  tr.setPitch(pitch); tr.setBearing(bearing); tr.setPadding(pad); tr.setElevation(0); let zoom = 8.4; tr.setCenter(new maplibregl.LngLat(-122.1, 37.8)); tr.setZoom(zoom);
  for (let n = 0; n < 16; n++) {
    const q = points.map(p => tr.locationToScreenPoint(new maplibregl.LngLat(...p))), x = q.map(p => p.x), y = q.map(p => p.y), l = Math.min(...x), r = Math.max(...x), t = Math.min(...y), b = Math.max(...y);
    zoom = clamp(zoom + .6 * Math.log2(Math.min(Math.max(40, box[2] - box[0]) / (r - l), Math.max(40, box[3] - box[1]) / (b - t))), ZOOM[0], most);
    const c = tr.locationToScreenPoint(tr.center);
    tr.setCenter(tr.screenPointToLocation(new maplibregl.Point(c.x + .7 * ((l + r) / 2 - (box[0] + box[2]) / 2), c.y + .7 * (b - box[3] + (1 - low) * (box[3] - box[1] - b + t))))); tr.setZoom(zoom);
  }
  return { center: tr.center, zoom, pitch, bearing };
}
