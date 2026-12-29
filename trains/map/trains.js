// The moving vehicles, drawn straight on the graphics card as a MapLibre custom layer. Every car is one copy of a model from models.js, laid between two
// points of its own track. At most five draw calls: shadows and light on the ground, the track under a ridden train, the see-through shapes of hidden trains,
// the trains, their lamps.
import { brink } from './landmarks.js';
import { line, vehicle } from '../lib/look.js';
import { where, speed, over, starts } from '../lib/engine.js';
import { gapAt } from '../lib/bundles.js';
import { nearest, hav } from '../lib/geo.js';
import { rollingStock, MATERIAL } from './models.js';

const SLEEPER = 8, SPAN = 56, BED = 12; // metres between the sleepers drawn, and between the posts of an overhead line; numbers for each box beside the track
const C = 40075016.686, STEP = 30, EACH = 24, MOST = 48, SEAMS = .3; // metres round the equator; metres between height samples; numbers a car; cars a train; gap between cars, in car widths
const KINDS = 12, LIVE = 1, PICKED = 2, FRONT = 4, BACK = 8, BOAT = 16, SEAM = 32, SEAM2 = 64, INSIDE = 128, RIDDEN = 256;
const NONE = [], clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smooth = (a, b, x) => (x = clamp((x - a) / (b - a), 0, 1), x * x * (3 - 2 * x));
const pick = (table, z) => { // value at zoom z from [zoom, value] pairs
  if (z <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) if (z <= table[i][0]) { const [a, p] = table[i - 1], [b, q] = table[i]; return p + (z - a) / (b - a) * (q - p); }
  return table[table.length - 1][1];
};
// The least length and width on the screen, in pixels by zoom. Close up the true size is larger than these and takes over.
const LEAST = {
  rail: { long: [[7, 15], [9, 20], [11, 23], [14, 25], [15.5, 0]], wide: [[7, 3.6], [9, 4.4], [11, 5.2], [13, 6.2], [14, 6.8], [16, 8.5], [18, 9]] },
  light: { long: [[8.5, 2.6], [9.5, 3], [10.3, 6], [11, 9], [13, 13], [14.2, 15], [15.6, 8]], wide: [[8.5, 2.6], [9.5, 2.9], [11, 3.2], [13, 4.8], [14.2, 5.2], [16, 6.5], [18, 7]] },
  boat: { long: [[8, 7], [9.5, 9], [11, 11], [13, 15], [15.2, 0]], wide: [[8, 3], [9.5, 3.8], [11, 4.4], [13, 6], [15.2, 0]] },
};
const CLASS = { metro: 'rail', emu: 'rail', dmu: 'rail', loco: 'rail', ferry: 'boat' }; // the others are light

// Tunnels through hills, from portal to portal. A train inside is drawn as a see-through shape even though its line runs over the top.
const TUNNELS = {
  bart: [[[-122.2376, 37.8516], [-122.1882, 37.8744]]], caltrain: [[[-122.4014, 37.7111], [-122.3979, 37.7211]], [[-122.3959, 37.73], [-122.3949, 37.7375]]],
  smart: [[[-122.5312, 37.9909], [-122.5278, 37.9881]], [[-122.5078, 37.9534], [-122.5102, 37.9509]]], muni: [[[-122.4352, 37.7626], [-122.4655, 37.741]], [[-122.4345, 37.7692], [-122.4495, 37.766]]],
};

// --- tracks, ready for quick lookups ---------------------------------------------------------------------------------------
/** A track on MapLibre's flat plan, in metres at the equator: points, which way is right at both ends of each piece, and room for ground heights. */
function lay(track) {
  const { line: pts, cum, len } = track, n = pts.length, x = new Float64Array(n), y = new Float64Array(n), right = new Float32Array(4 * n), ends = [0];
  for (let i = 0; i < n; i++) { x[i] = pts[i][0] / 360 * C; y[i] = Math.asinh(Math.tan(pts[i][1] * Math.PI / 180)) / (2 * Math.PI) * C; }
  for (let i = 0; i < n - 1; i++) { const e = x[i + 1] - x[i], v = y[i + 1] - y[i], h = Math.hypot(e, v) || 1; right[4 * i] = right[4 * i + 2] = v / h; right[4 * i + 1] = right[4 * i + 3] = -e / h; }
  for (let i = 1; i < n - 1; i++) { // join the pieces, so that a line moved sideways stays whole at a bend; a full turn back stays open
    const a = 4 * i - 2, b = 4 * i, dot = right[a] * right[b] + right[a + 1] * right[b + 1]; if (dot < -.6) { if (dot < -.8) ends.push(cum[i]); continue; }
    const k = 1 / Math.max(1 + dot, .7); right[a] = right[b] = (right[a] + right[b]) * k; right[a + 1] = right[b + 1] = (right[a + 1] + right[b + 1]) * k;
  }
  const m = Math.ceil(len / STEP) + 2;
  return { pts, cum, len, n, x, y, right, ends: [...ends, len], z: new Float32Array(m), age: new Uint16Array(m), aside: null, at: 0 };
}

export function trainsLayer({ map, bundle, height, still }) {
  const stock = rollingStock(), rails = new WeakMap(), lines = new WeakMap(), byKey = new Map(), byRun = new WeakMap();
  let list = [], cars = new Float32Array(EACH * 256), used = 0, bed = new Float32Array(BED * 256), laid = 0, rate = 0, mood = 0, full = 1, gone = false;
  let t0 = null, tick0 = 0, wants = true, picked = null, ridden = null, trip = null;

  // --- the camera, once for every picture ----------------------------------------------------------------------------------
  // Places are worked out in double precision from a point near the middle of the view, so nothing trembles close up.
  const cam = { m: new Float32Array(16), zoom: 0, px: 1, gap: 0, ox: 0, oy: 0, near: 0, open: 0, w0: 1, stretch: 1, view: [0, 0, 1], sizes: { rail: [0, 0], light: [0, 0], boat: [0, 0] } };
  const planes = new Float64Array(20); // the edges of the view
  function look() {
    const c = map.getCenter(), z = map.getZoom(), lat = c.lat * Math.PI / 180;
    cam.zoom = z; cam.stretch = 1 / Math.cos(lat); cam.unit = C / (512 * 2 ** z); cam.px = cam.unit / cam.stretch; // metres at the equator, and here, in a pixel
    cam.ox = c.lng / 360 * C; cam.oy = Math.asinh(Math.tan(lat)) / (2 * Math.PI) * C; cam.gap = gapAt(z) * cam.unit; cam.near = smooth(12.5, 14, z); cam.open = smooth(13.8, 15.3, z);
    for (const k in LEAST) { cam.sizes[k][0] = pick(LEAST[k].long, z) * cam.px; cam.sizes[k][1] = pick(LEAST[k].wide, z) * cam.px; }
  }
  function lens(args) {
    const a = args.defaultProjectionData.mainMatrix, k = cam.stretch / C, x = cam.ox / C + .5, y = .5 - cam.oy / C, m = cam.m, p = planes, b = map.getBearing() * Math.PI / 180, q = map.getPitch() * Math.PI / 180;
    for (let r = 0; r < 4; r++) { m[r] = a[r] * k; m[4 + r] = -a[4 + r] * k; m[8 + r] = a[8 + r] * k; m[12 + r] = a[r] * x + a[4 + r] * y + a[12 + r]; }
    for (let i = 0; i < 4; i++) { p[i] = m[4 * i + 3] + m[4 * i]; p[4 + i] = m[4 * i + 3] - m[4 * i]; p[8 + i] = m[4 * i + 3] + m[4 * i + 1]; p[12 + i] = m[4 * i + 3] - m[4 * i + 1]; p[16 + i] = m[4 * i + 3]; }
    cam.view[0] = -Math.sin(b) * Math.sin(q); cam.view[1] = -Math.cos(b) * Math.sin(q); cam.view[2] = Math.cos(q); // towards the eye
    cam.w0 = m[15]; cam.depth = [-args.projectionMatrix[10], args.projectionMatrix[14], args.nearZ * 1.02]; [cam.end, cam.haze] = brink(map, args);
  }
  const inView = (x, y, z, r) => { for (let i = 0; i < 20; i += 4) if (planes[i] * x + planes[i + 1] * y + planes[i + 2] * z + planes[i + 3] < -r * Math.hypot(planes[i], planes[i + 1], planes[i + 2])) return false; return true; };

  // --- the ground, sampled every so often along each track and kept ----------------------------------------------------------
  let age = 1, aged = 0, dirty = false, ration = 0, owing = false; const q = [0, 0];
  const older = e => { if (!e || e.type !== 'data' || (e.dataType === 'source' && e.tile && map.getTerrain()?.source === e.sourceId)) dirty = true; };
  function level(r, i) {
    if (r.age[i] !== age) {
      if (ration > 0 || !r.age[i]) {
        ration--; const d = Math.min(i * STEP, r.len), k = seek(r, d), f = (d - r.cum[k]) / (r.cum[k + 1] - r.cum[k] || 1), a = r.pts[k], b = r.pts[k + 1];
        q[0] = a[0] + f * (b[0] - a[0]); q[1] = a[1] + f * (b[1] - a[1]); r.z[i] = height(q) || 0; r.age[i] = age;
      } else owing = true;
    }
    return r.z[i];
  }
  const ground = (r, d) => { const f = clamp(d, 0, r.len) / STEP, i = f | 0, a = level(r, i); return a + (f - i) * (level(r, i + 1) - a); };

  // The two directions of a line are often some metres apart in the timetable's shapes, but one line is drawn for both. These are the steps from each to it, or to the branch it takes.
  function aside(r, i) {
    const s = r.aside, j = 3 * i; if (s[j + 2]) return j; s[j + 2] = 1;
    const d = Math.min(i * STEP, r.len), k = seek(r, d), f = (d - r.cum[k]) / (r.cum[k + 1] - r.cum[k] || 1), a = r.pts[k], b = r.pts[k + 1], x = r.x[k] + f * (r.x[k + 1] - r.x[k]), y = r.y[k] + f * (r.y[k + 1] - r.y[k]);
    const here = [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])]; let off = Infinity, to = 0, on; for (const t of r.drawn) { const [m, e] = nearest(t, here); if (m < off - 1) { off = m; to = e; on = t; } } if (off > r.most) return j; // farther off, nothing is drawn for it (lib/bundles.js)
    const o = lines.get(on), n = seek(o, to), g = (to - o.cum[n]) / (o.cum[n + 1] - o.cum[n] || 1), near = 1 - smooth(.8 * r.most, r.most, off);
    s[j] = near * (o.x[n] + g * (o.x[n + 1] - o.x[n]) - x); s[j + 1] = near * (o.y[n] + g * (o.y[n + 1] - o.y[n]) - y); return j;
  }

  // --- places along a track ------------------------------------------------------------------------------------------------
  function seek(r, d) { // the piece of track that holds distance d; mostly the one asked for last or its neighbor
    const { cum, n } = r; let i = r.at;
    if (d < cum[i] || d > cum[i + 1]) {
      if (i < n - 2 && d >= cum[i + 1] && d <= cum[i + 2]) i++;
      else { let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = lo + hi >> 1; cum[m] <= d ? lo = m : hi = m; } i = lo; }
    }
    return r.at = i;
  }
  const P = new Float64Array(2); // where place() puts its answer: metres at the equator
  function place(v, d) { // beyond either end the track goes straight on
    const r = v.rail, i = seek(r, clamp(d, 0, r.len)), f = (d - r.cum[i]) / (r.cum[i + 1] - r.cum[i] || 1), g = clamp(f, 0, 1), s = bundle.side(v.run, clamp(d, 0, r.len)) * cam.gap, w = r.right, j = 4 * i;
    P[0] = r.x[i] + f * (r.x[i + 1] - r.x[i]) + s * (w[j] + g * (w[j + 2] - w[j])); P[1] = r.y[i] + f * (r.y[i + 1] - r.y[i]) + s * (w[j + 1] + g * (w[j + 3] - w[j + 1]));
    if (r.drawn) { const h = clamp(d, 0, r.len) / STEP, m = h | 0, a = aside(r, m), b = aside(r, m + 1), t = r.aside; P[0] += t[a] + (h - m) * (t[b] - t[a]); P[1] += t[a + 1] + (h - m) * (t[b + 1] - t[a + 1]); }
  }
  /** The middle of the drawn train. It stays on its line: it stands with its end at a terminal and pulls ahead smoothly, and it turns back whole. */
  function middle(v) {
    const { ends } = v.rail, d = v.s; let i = 1; while (i < ends.length - 1 && d > ends[i]) i++;
    const a = ends[i - 1], b = ends[i], h = Math.max(.1, Math.min(v.long / 2, (b - a) / 4)), x = d - a, y = b - d;
    return x < 2 * h ? a + h + x * x / (4 * h) : y < 2 * h ? b - h - y * y / (4 * h) : d;
  }

  // --- one train -------------------------------------------------------------------------------------------------------------
  function join(run) {
    const l = line(run.sys, run.pat.route), c = parseInt(l.color.slice(1), 16); let by = rails.get(run.track); if (!by) rails.set(run.track, by = {});
    let r = by[l.id];
    if (!r) {
      r = by[l.id] = lay(run.track); const own = bundle.lines?.find(x => x.sys === run.sys && x.id === l.id);
      if (own && own.track !== run.track) { r.drawn = own.tracks || [own.track]; r.most = CLASS[vehicle(run).style] === 'rail' ? 100 : 40; r.aside = new Float32Array(3 * r.z.length); for (const t of r.drawn) if (!lines.has(t)) lines.set(t, lay(t)); }
      r.tunnels = (TUNNELS[run.sys.key] || []).map(([a, b]) => { const p = nearest(run.track, a), q = nearest(run.track, b); return p[0] + q[0] < 200 && Math.abs(p[1] - q[1]) < 1.5 * hav(a, b) ? [Math.min(p[1], q[1]), Math.max(p[1], q[1])] : null; }).filter(Boolean);
    }
    return dress({ run, rail: r, color: [(c >> 16) / 255, (c >> 8 & 255) / 255, (c & 255) / 255], g: NaN, s: 0, off: 0, pace: 0, far: false, shown: -1e9, seen: false, big: 0, grow: 1, long: 0, wide: 0, tall: 0, first: 0, count: 0 });
  }
  function dress(v) { // its cars; asked again when a live report changes, because that may say how many there are
    const { style, cars: n, long, wide, tall } = vehicle(v.run), split = style === 'tram' ? long > 25 ? 3 : 2 : 1;
    v.report = v.run.report; v.style = style; v.parts = clamp(Math.round(n) * split, 1, MOST); v.split = split; v.each = long / split; v.true = n * long; v.w = wide; v.h = tall;
    v.kind = CLASS[style] || 'light'; v.models = stock.trains[style]; return v;
  }
  function size(v, away) { // drawn length, width and height in metres. away: how much further off than the middle of the view, as a factor
    const [long, wide] = cam.sizes[v.kind], k = clamp(away ** .45, .9, 1.7) * (1 + .4 * v.big), l = long * k, w = Math.max(v.w, wide * k), r = v.h / v.w;
    v.long = v.grow * (l > 0 ? (v.true ** 6 + l ** 6) ** (1 / 6) : v.true); v.wide = v.grow * w; v.tall = v.wide * (Math.min(r, .95) + (r - Math.min(r, .95)) * cam.open);
  }

  const jx = new Float64Array(MOST + 1), jy = new Float64Array(MOST + 1), jz = new Float64Array(MOST + 1); // the joints between its cars
  /** Put one train's cars into the list for the graphics card. Leaves it out when it is off the screen. */
  function couple(v) {
    v.seen = false; v.count = 0; if (v.grow <= 0) return;
    size(v, 1); place(v, middle(v));
    const mx = (P[0] - cam.ox) / cam.stretch, my = (P[1] - cam.oy) / cam.stretch, r = v.rail, i0 = clamp(v.s, 0, r.len) / STEP | 0, z = r.z[i0];
    if (!inView(mx, my, z, v.long + (r.age[i0] ? 60 * cam.px : 1500))) return;
    const deep = cam.m[3] * mx + cam.m[7] * my + cam.m[11] * z + cam.m[15], away = deep / cam.w0, seen = (v.big ? 1 : (1 - smooth(5, 8, away)) * (trip && !trip.has(v.run.key) ? .35 : 1)) * (1 - cam.haze * smooth(.7, .95, deep / cam.end)); if (seen < .02) return; // towards the horizon trains dissolve like the land
    size(v, Math.max(.2, away));
    v.seen = true; v.shown = v.s; v.first = used;
    const near = cam.near > 0 && cam.zoom > cam.swap, n = near ? v.parts : clamp(Math.ceil(v.long / cam.px / 5), 1, Math.min(6, Math.max(v.parts, 2)));
    const front = middle(v) + v.long / 2, part = v.long / n, w = v.wide, marks = (v.run.live ? LIVE : 0) | (v.style === 'ferry' ? BOAT : 0) | (v.big > .01 ? PICKED : 0) | (v.run.key === ridden?.key ? RIDDEN : 0);
    while ((used + n) * EACH > cars.length) { const more = new Float32Array(cars.length * 2); more.set(cars); cars = more; }
    for (let i = 0; i <= n; i++) { const d = front - i * part; place(v, d); jx[i] = (P[0] - cam.ox) / cam.stretch; jy[i] = (P[1] - cam.oy) / cam.stretch; jz[i] = ground(r, d); }
    const gap = near && v.parts > 1 ? SEAMS * w * cam.open : 0, boat = v.style === 'ferry' ? clamp(Math.abs(speed(v.run, t0)) / 9, 0, 1) : 0, sc = w / v.w;
    const under = full && cam.zoom > 11 && map.getTerrain() ? r.tunnels : NONE;
    for (let i = 0, o = used * EACH; i < n; i++, o += EACH) { // front to back
      let inside = 0; for (const [p, q] of under) if (front - (i + .5) * part > p && front - (i + .5) * part < q) inside = INSIDE;
      const { split } = v, j = i % split, first = split > 1 ? !j : !i, turned = near && !first && (split > 1 ? j === split - 1 : i === n - 1); // a tram's middle joints stay closed
      const model = !near ? stock.far : v.models[first ? 0 : turned ? 2 : 1], a = turned ? i : i + 1, b = turned ? i + 1 : i, half = gap / 2 / part; // a: the car's own back end
      const before = j ? 0 : half, after = j === split - 1 ? half : 0, g = turned ? before : after, h = turned ? after : before;
      const ex = jx[b] - jx[a], ey = jy[b] - jy[a], ez = jz[b] - jz[a];
      cars[o] = jx[a] + g * ex; cars[o + 1] = jy[a] + g * ey; cars[o + 2] = jz[a] + g * ez; cars[o + 3] = w; cars[o + 4] = jx[b] - h * ex; cars[o + 5] = jy[b] - h * ey; cars[o + 6] = jz[b] - h * ez; cars[o + 7] = v.tall;
      bend(o + 8, a, n, turned); bend(o + 10, b, n, turned);
      cars[o + 12] = a * part / w; cars[o + 13] = b * part / w; cars[o + 14] = v.long / w; cars[o + 15] = boat;
      cars[o + 16] = v.color[0]; cars[o + 17] = v.color[1]; cars[o + 18] = v.color[2]; cars[o + 19] = (marks | (i ? 0 : FRONT) | (i === n - 1 ? BACK : 0) | (g > 0 ? SEAM : 0) | (h > 0 ? SEAM2 : 0) | inside) + seen * .99;
      cars[o + 20] = model[0]; cars[o + 21] = model[1]; cars[o + 22] = near ? v.each : 1; cars[o + 23] = near ? Math.min(sc, part / v.each * 1.6) * v.each / part : 1;
    }
    v.count = n; used += n;
  }
  function bend(o, i, n, turned) { // direction of travel at a joint, so that neighbors meet without a crack
    const a = Math.min(n, i + 1), b = Math.max(0, i - 1), e = jx[b] - jx[a], y = jy[b] - jy[a], h = (Math.hypot(e, y) || 1) * (turned ? -1 : 1); cars[o] = e / h; cars[o + 1] = y / h;
  }

  const rows = new WeakMap(); // pattern -> for each stop, the pieces of painted line around it but for the ferries': both ends in metres at the equator, and the line's place
  function around(v, k) {
    const { run } = v, { lines = NONE } = bundle; let by = rows.get(run.pat); if (by?.lines !== lines) rows.set(run.pat, by = { lines, at: [] }); if (by.at[k]) return by.at[k];
    const r = v.rail, d = clamp(run.pat.d[k], 0, r.len), i = seek(r, d), f = (d - r.cum[i]) / (r.cum[i + 1] - r.cum[i] || 1), a = r.pts[i], b = r.pts[i + 1], x = a[0] + f * (b[0] - a[0]), y = a[1] + f * (b[1] - a[1]), my = 111195, mx = my * Math.cos(y * Math.PI / 180), out = by.at[k] = [];
    const flat = p => [p[0] / 360 * C, Math.asinh(Math.tan(p[1] * Math.PI / 180)) / (2 * Math.PI) * C];
    for (const l of lines) if (l.sys.key !== 'ferry') for (const { coords, side } of l.pieces) for (let j = 1; j < coords.length; j++) {
      const p = coords[j - 1], q = coords[j], px = (p[0] - x) * mx, py = (p[1] - y) * my, ex = (q[0] - p[0]) * mx, ey = (q[1] - p[1]) * my, h2 = ex * ex + ey * ey; if (!h2) continue;
      const g = clamp(-(px * ex + py * ey) / h2, 0, 1); if (Math.hypot(px + g * ex, py + g * ey) < 400) out.push([...flat(p), ...flat(q), side]);
    }
    return out;
  }
  /** How far the lines beside a stretch of track reach, in metres to its left and to its right. A line counts when a platform `room` metres wide would touch it; the platform goes beyond it then. */
  function beside(v, k, row, lane, room) {
    const all = [], out = [0, 0], { ox, oy, stretch } = cam;
    for (const [x, y, , e, n] of row) for (const [x0, y0, x1, y1, side] of around(v, k)) {
      const ax = (x0 - ox) / stretch - x, ay = (y0 - oy) / stretch - y, dx = (x1 - x0) / stretch, dy = (y1 - y0) / stretch, on = dy * e - dx * n; if (Math.abs(on) < .5 * Math.hypot(dx, dy)) continue; // it only crosses
      const f = (ax * n - ay * e) / on, w = (ax + f * dx) * e + (ay + f * dy) * n + side * lane * Math.sign(on); if (f >= 0 && f <= 1 && Math.abs(w) < 40) all.push(w);
    }
    for (const w of all.sort((a, b) => Math.abs(a) - Math.abs(b))) { const i = w < 0 ? 0 : 1, a = Math.abs(w); if (a > out[i] + .2 * lane && a < out[i] + lane + room) out[i] = a; }
    return out;
  }
  /** The track around a railroad train somebody rides: sleepers, the platforms where it calls, and over Caltrain's electric line the posts and the wire. What rushes by shows how fast it goes. */
  function track(v) {
    const r = v.rail, much = v.big * smooth(15.5, 16.2, cam.zoom) * (1 - smooth(60, 130, Math.abs(rate))); if (!v.seen || v.kind !== 'rail' || much < .02) return;
    const d0 = middle(v), lane = cam.gap / cam.stretch, px = cam.px, wire = v.style === 'emu', under = map.getTerrain() ? r.tunnels : NONE;
    const span = (x, y, z, e, n, X, Y, Z, E, N, kind, tall, a) => { if ((laid + 1) * BED > bed.length) { const more = new Float32Array(bed.length * 2); more.set(bed); bed = more; } bed.set([x, y, z, kind + a * .99, X, Y, Z, tall, e, n, E, N], laid++ * BED); };
    const put = (x, y, z, kind, e, n, along, tall, a) => { const h = along / (Math.hypot(e, n) || 1), p = -n * h, q = e * h; span(x - p, y - q, z, e, n, x + p, y + q, z, e, n, kind, tall, a); };
    const spot = (d, k = 0) => { place(v, d); const i = 4 * r.at, w = r.right, f = clamp((d - r.cum[r.at]) / (r.cum[r.at + 1] - r.cum[r.at] || 1), 0, 1), e = w[i] + f * (w[i + 2] - w[i]), n = w[i + 1] + f * (w[i + 3] - w[i + 1]), h = Math.hypot(e, n) || 1; return [(P[0] - cam.ox) / cam.stretch, (P[1] - cam.oy) / cam.stretch, ground(r, d), e / h, n / h]; };
    const each = (gap, from, to, f) => { for (let k = Math.max(0, Math.ceil((d0 - from) / gap)); k * gap <= Math.min(r.len, d0 + to); k++) { const d = k * gap; if (!under.some(([p, q]) => d > p && d < q)) f(d, much * (1 - smooth(to * .45, to, d - d0))); } };
    each(SLEEPER, 260, 520, (d, a) => { const [x, y, z, e, n] = spot(d), h = lane * .46; put(x, y, z + .1, 0, e * h, n * h, Math.max(.4, .6 * px), .15, a); });
    const { d: stops } = v.run.pat, now = v.s, edge = Math.max(.4, .9 * px), deep = Math.max(5, v.wide), tall = .22 * v.tall, room = Math.max(0, v.wide * .62 - lane / 2) + edge;
    for (let k = 0; k < stops.length; k++) if (stops[k] > d0 - 800 && stops[k] < d0 + 1100) {
      v.s = stops[k]; const m = middle(v), half = v.long * .53, n = Math.ceil(half / 10), piece = 2 * half / n, row = Array.from({ length: n + 1 }, (_, j) => spot(m - half + j * piece)), far = beside(v, k, row, lane, room + deep); v.s = now;
      for (let j = 1; j <= n; j++) {
        const p = row[j - 1], q = row[j], a = much * (1 - smooth(500, 1000, m - half + j * piece - d0));
        if (a > .02) for (const s of [-1, 1]) for (const [kind, w, tip] of [[2, deep / 2, 1], [3, edge, 1.05]]) { const o = s * (far[s < 0 ? 0 : 1] + lane / 2 + room + w); span(p[0] + p[3] * o, p[1] + p[4] * o, p[2], p[3] * w, p[4] * w, q[0] + q[3] * o, q[1] + q[4] * o, q[2], q[3] * w, q[4] * w, kind, tall * tip, a); }
      }
    }
    if (!wire) return; let last = null; const side = lane * .5 + v.wide * .35, high = v.tall * 1.75, thin = Math.max(.14, .5 * px);
    each(SPAN, 220, 620, (d, a) => {
      const [x, y, z, e, n] = spot(d);
      for (const s of [-1, 1]) { put(x + s * e * side, y + s * n * side, z, 1, e * thin, n * thin, thin, high, a); put(x + s * e * side * .55, y + s * n * side * .55, z + high * .9, 1, e * side * .5, n * side * .5, thin * .7, thin, a); }
      if (last && d - last.d < SPAN + 1) { const h = Math.hypot(x - last.x, y - last.y) || 1, w = Math.max(.05, .3 * px); put((x + last.x) / 2, (y + last.y) / 2, (z + last.z) / 2 + high * .84, 1, (y - last.y) / h * w, (last.x - x) / h * w, h / 2, w, a * .8); }
      last = { d, x, y, z };
    });
  }

  // --- the graphics card -----------------------------------------------------------------------------------------------------
  let gl = null, kit = null;
  function build() {
    const make = (vs, fs) => {
      const p = gl.createProgram();
      for (const [type, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s); gl.deleteShader(s); }
      gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw Error('trains: ' + gl.getProgramInfoLog(p) + gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join(''));
      const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const { name } = gl.getActiveUniform(p, i); u[name.replace('[0]', '')] = gl.getUniformLocation(p, name); }
      return { p, u };
    };
    kit = { ground: make(GROUND_V, GROUND_F), body: make(BODY_V, BODY_F), lamp: make(LAMP_V, LAMP_F), vao: gl.createVertexArray(), buffer: gl.createBuffer(), texture: gl.createTexture(), bed: make(BED_V, BED_F), bedVao: gl.createVertexArray(), bedBuffer: gl.createBuffer() };
    gl.bindVertexArray(kit.bedVao); gl.bindBuffer(gl.ARRAY_BUFFER, kit.bedBuffer); for (let i = 0; i < BED / 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, BED * 4, i * 16); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(kit.vao); gl.bindBuffer(gl.ARRAY_BUFFER, kit.buffer);
    for (let i = 0; i < EACH / 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, EACH * 4, i * 16); gl.vertexAttribDivisor(i, 1); }
    const rows = Math.ceil(stock.points.length / 4 / 512), data = new Float32Array(rows * 2048); data.set(stock.points); // two pixels a corner, 256 corners a row
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, kit.texture); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 512, rows, 0, gl.RGBA, gl.FLOAT, data);
    for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, x);
  }
  function use({ p, u }) {
    gl.useProgram(p); gl.uniformMatrix4fv(u.uM, false, cam.m); gl.uniform3fv(u.uDepth, cam.depth); gl.uniform4f(u.uSee, cam.px, cam.near, cam.open, mood); return u;
  }
  function draw(context, args) {
    if (gone || !list.length || t0 === null) return;
    if (!kit) { gl = context; build(); }
    const now = performance.now(); if (dirty && now - aged > 300) { dirty = false; aged = now; age = age % 65535 + 1; } ration = 300; owing = dirty;
    cam.swap = full ? 12.5 : 13.6; look(); lens(args); used = laid = 0; for (const v of list) couple(v); const own = ridden && byKey.get(ridden.key); if (own) track(own);
    wants = false; if (!used) return;
    gl.bindVertexArray(kit.vao); gl.bindBuffer(gl.ARRAY_BUFFER, kit.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, cars.byteLength, gl.STREAM_DRAW); gl.bufferSubData(gl.ARRAY_BUFFER, 0, cars, 0, used * EACH); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, kit.texture);
    gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.depthMask(false);
    use(kit.ground); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, used);
    if (laid) {
      gl.bindVertexArray(kit.bedVao); gl.bindBuffer(gl.ARRAY_BUFFER, kit.bedBuffer); gl.bufferData(gl.ARRAY_BUFFER, bed.subarray(0, laid * BED), gl.STREAM_DRAW);
      const { u } = kit.bed; use(kit.bed); gl.uniform1f(u.uNear, own.wide * .5); gl.depthMask(true); gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, laid); gl.depthMask(false); gl.bindVertexArray(kit.vao); gl.bindBuffer(gl.ARRAY_BUFFER, kit.buffer);
    }
    let most = 0; for (let i = 0; i < used; i++) most = Math.max(most, cars[i * EACH + 21]);
    let u = use(kit.body); gl.uniform1i(u.uPoints, 0); gl.uniform4fv(u.uPaint, stock.paint); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(gl.CCW);
    if (full) { gl.uniform2f(u.uGhost, stock.far[0], stock.far[1]); gl.depthFunc(gl.GREATER); gl.drawArraysInstanced(gl.TRIANGLES, 0, stock.far[1], used); } // what a hill or a building hides
    gl.uniform2f(u.uGhost, 0, 0); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.drawArraysInstanced(gl.TRIANGLES, 0, most, used); gl.disable(gl.CULL_FACE);
    if (mood > .02) { u = use(kit.lamp); gl.uniform3fv(u.uView, cam.view); gl.depthMask(false); gl.drawArraysInstanced(gl.TRIANGLES, 0, 12, used); gl.depthMask(true); }
    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null); gl.bindTexture(gl.TEXTURE_2D, null);
  }
  const lost = () => { kit = null; }; // MapLibre drops custom layers when the context is lost; added again, this one builds itself anew
  const listen = on => { for (const [name, f] of [['data', older], ['terrain', older], ['moveend', older], ['webglcontextlost', lost]]) map[on ? 'on' : 'off'](name, f); };

  const layer = {
    id: 'trains', type: 'custom', renderingMode: '3d',
    onAdd() { listen(false); listen(true); gone = false; kit = null; wants = true; older(); },
    render: draw,
    onRemove(m, context) {
      gone = true; listen(false);
      if (kit && !context.isContextLost()) { for (const k of ['ground', 'bed', 'body', 'lamp']) context.deleteProgram(kit[k].p); for (const k of ['vao', 'bedVao']) context.deleteVertexArray(kit[k]); for (const k of ['buffer', 'bedBuffer']) context.deleteBuffer(kit[k]); context.deleteTexture(kit.texture); }
      kit = null;
    },
  };

  return {
    layer,
    set(runs) {
      const had = new Map(byKey); byKey.clear(); list = [];
      for (const run of runs) {
        let v = had.get(run.key); if (!v || v.rail.pts !== run.track.line) v = join(run); else if (v.run !== run) { v.run = run; dress(v); }
        byKey.set(run.key, v); byRun.set(run, v); list.push(v);
      }
      list.sort((a, b) => (b.kind === 'light') - (a.kind === 'light')); wants = true; // the big railroads last, over the streetcars
    },
    /** picked, ridden: runs that stand out; planned: the keys of a trip's runs, beside which all others step back. */
    frame(t, { picked: p = null, ridden: r = null, planned = null } = {}) {
      const now = performance.now(), wait = (now - tick0) / 1000, dt = t0 === null ? 0 : t - t0, jump = t0 === null || dt < -.5 || dt > 60 + 400 * wait, real = clamp(wait, 0, .1);
      let moves = trip !== planned; picked = p; ridden = r; trip = planned;
      for (const v of list) {
        const { run } = v, g = where(run, t), g0 = t0 === null ? g : where(run, t0), first = !v.report && run.report; if (v.report !== run.report) { dress(v); moves = true; }
        if (jump || isNaN(v.g) || still) { v.off = v.pace = 0; v.far = false; }
        else {
          const change = v.g - g0; // not zero: a new report has moved it since the last picture
          if (Math.abs(change) > .01) { v.off += change; v.far = first || v.off > where(run, t + 90) - g + 1; }
          if (v.off) { // ease over to the true place. A train shown too far ahead only slows down and waits, if the true one gets there within a minute and a half; if not, or after its first report, it goes straight there
            v.pace += (-2.6 * v.off - 3.2 * v.pace) * real; let step = v.pace * real; if (!v.far) { step = Math.max(step, -.9 * Math.max(0, g - g0)); v.pace = real ? step / real : 0; }
            v.off += step; if (Math.abs(v.off) < .5 && Math.abs(v.pace) < 2 && (v.off < 0 || v.far || v.off <= .5 * (g - g0))) { v.off = v.pace = 0; v.far = false; }
          }
        }
        if (run.key === r?.key && t0 !== null) rate += clamp(real * 4, 0, 1) * (clamp((g + v.off - v.s) / Math.max(real, .004), -900, 900) - rate) || 0; // how fast it runs over the screen, in metres a second of real time
        v.g = g; v.s = g + v.off;
        const last = over(run), grow = still ? 1 : clamp(Math.min(t - starts(run), last + 40 - t) / 4, 0, 1), big = run.key === picked?.key || run.key === ridden?.key ? 1 : 0;
        if (grow !== v.grow) { v.grow = grow; moves = true; }
        if (big !== v.big) { v.big = still ? big : big ? Math.min(1, v.big + real * 5) : Math.max(0, v.big - real * 5); moves = true; }
        if (v.seen && Math.abs(v.s - v.shown) > .12 * cam.px) moves = true;
      }
      t0 = t; tick0 = now; if (!gone && (moves || wants || jump || owing)) map.triggerRepaint();
    },
    spot(run) {
      const v = byRun.get(run) || byKey.get(run.key); if (!v || isNaN(v.g) || byKey.get(run.key) !== v) return null;
      if (!v.seen) { look(); size(v, 1); }
      const d = middle(v), h = Math.max(15, Math.min(v.long / 4, 120)); place(v, d + h); const [x, y] = P; place(v, d - h); const l = Math.hypot(x - P[0], y - P[1]) || 1, e = (x - P[0]) / l, n = (y - P[1]) / l; place(v, d);
      return { p: [P[0] / C * 360, Math.atan(Math.sinh(P[1] / C * 2 * Math.PI)) * 180 / Math.PI], d, e, n, z: ground(v.rail, d) };
    },
    hit(point, radius = 24) {
      const { m } = cam, { clientWidth: W, clientHeight: H } = map.getCanvas(), px = point.x ?? point[0], py = point.y ?? point[1]; let best = null, least = radius;
      const see = (x, y, z) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) * W / 2, (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * H / 2, w]; };
      for (const v of list) for (let i = v.first, end = v.first + v.count; i < end; i++) {
        const o = i * EACH, up = cars[o + 7] / 2, [ax, ay, w] = see(cars[o], cars[o + 1], cars[o + 2] + up), [bx, by] = see(cars[o + 4], cars[o + 5], cars[o + 6] + up); if (!(w > 0)) continue;
        const f = clamp(((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1), 0, 1), d = Math.max(0, Math.hypot(ax + f * (bx - ax) - px, ay + f * (by - ay) - py) - cars[o + 3] / cam.px * cam.w0 / w / 2);
        if (d < least || (d === least && v.kind !== 'light')) { least = d; best = v.run; }
      }
      return best;
    },
    mood(m) { m = clamp(m, 0, 1); if (Math.abs(m - mood) > .002 || (m !== mood && (m === 0 || m === 1))) { mood = m; wants = true; } },
    quality(x) { full = x ? 1 : 0; wants = true; },
  };
}

// --- shaders -----------------------------------------------------------------------------------------------------------------
// Local metres: x east, y north, z up, from the middle of the view. uSee: metres in a pixel, close up (0 to 1), gaps open (0 to 1), night (0 to 1).
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform mat4 uM; uniform vec3 uDepth; uniform vec4 uSee;
`;
// Draws as if it were some metres nearer to the eye, so that an enlarged train on a slope is not half swallowed by the ground.
const SEEN = `
vec4 seen(vec3 p, float nearer) {
  vec4 c = uM * vec4(p, 1.); float w = clamp(c.w - nearer / uSee.x, uDepth.z, .99 * uDepth.y / (1. - uDepth.x)); if (c.w > uDepth.z) c.z = (uDepth.x * w + uDepth.y) / w * c.w; return c;
}
`;
const CAR = HEAD + SEEN + `
layout(location=0) in vec4 aBack;   // back end of the car; drawn width
layout(location=1) in vec4 aFront;  // front end of the car; drawn height
layout(location=2) in vec4 aWay;    // direction of travel at the back and at the front
layout(location=3) in vec4 aRow;    // widths from the front of the train to the back end, to the front end, to the end of the train; wake
layout(location=4) in vec4 aColor;  // the line's color; marks, and behind the point how strongly it is seen
layout(location=5) in vec4 aModel;  // first corner, corners, true length, how far fixed parts are stretched along
bool marked(int bit) { return (int(aColor.a) & bit) != 0; }
float strong() { return min(1., fract(aColor.a) / .985); }
float lift() { return aBack.w * .6 + 1.; }
`;

// Sleepers, posts, wire and platforms: plain boxes.
const BED_V = HEAD + SEEN + `
layout(location=0) in vec4 aFrom; // the middle of its foot at one end; what it is, and behind the point how strongly it is seen
layout(location=1) in vec4 aTo;   // the same at the other end; its height
layout(location=2) in vec4 aWide; // half its width across the track at either end, as steps east and north
uniform float uNear; flat out vec3 vN; flat out vec2 vWhat;
void main() {
  int f = gl_VertexID / 6, v = gl_VertexID % 6; float x = v == 1 || v == 2 || v == 4 ? 1. : -1., y = v == 2 || v == 4 || v == 5 ? 1. : -1., s = f == 1 || f == 3 ? 1. : -1.;
  float across = f == 0 || f > 2 ? x : s, along = f == 0 ? y : f < 3 ? x : s, up = f == 0 ? 1. : y * .5 + .5; bool end = along > 0.; vec2 w = end ? aWide.zw : aWide.xy, a = normalize(w + 1e-5);
  vec3 p = (end ? aTo.xyz : aFrom.xyz) + vec3(across * w, up * aTo.w); vN = f == 0 ? vec3(0., 0., 1.) : f < 3 ? vec3(s * a, 0.) : vec3(s * vec2(-a.y, a.x), 0.); vWhat = vec2(floor(aFrom.w), fract(aFrom.w) / .99); gl_Position = seen(p, uNear);
}`;
const BED_F = HEAD + `
flat in vec3 vN; flat in vec2 vWhat; out vec4 color;
void main() {
  float night = uSee.w, light = .72 + .36 * max(0., dot(vN, vec3(-.447, .497, .745))); bool post = vWhat.x > .5, deck = vWhat.x > 1.5, edge = vWhat.x > 2.5;
  vec3 c = deck ? (edge ? mix(vec3(.96, .78, .16), vec3(.74, .60, .20), night) : mix(vec3(.74, .75, .74), vec3(.40, .42, .44), night)) * light : post ? mix(vec3(.47, .52, .54) * light, vec3(.23, .29, .35) * light, night) : mix(vec3(.24, .22, .20), vec3(.42, .50, .57), night); float a = vWhat.y * (post ? .95 : .55); color = vec4(c * a, a);
}`;

const BODY_V = CAR + `
uniform sampler2D uPoints; uniform vec2 uGhost;
out vec3 vPoint; out vec3 vNormal; out vec3 vRow; flat out vec4 vColor; flat out ivec3 vKind; flat out float vStrong;
void main() {
  bool ghost = uGhost.y > 0.; int k = gl_VertexID + int(ghost ? uGhost.x : aModel.x);
  if (gl_VertexID >= int(ghost ? uGhost.y : aModel.y) || (!ghost && marked(${INSIDE}))) { gl_Position = vec4(0., 0., 2., 1.); return; }
  vec4 a = texelFetch(uPoints, ivec2(k % 256 * 2, k / 256), 0), b = texelFetch(uPoints, ivec2(k % 256 * 2 + 1, k / 256), 0);
  int code = int(b.w + .5), style = code / 8; float x = clamp(a.x + a.y / aModel.z * (ghost ? 1. : aModel.w), -.5, .5) + .5;
  vec3 axis = aFront.xyz - aBack.xyz; float len = max(length(axis.xy), 1e-3), slope = clamp(axis.z / len, -1., 1.);
  vec2 dir = normalize(mix(normalize(mix(aWay.xy, aWay.zw, x)), axis.xy / len, uSee.z)); vec2 side = vec2(-dir.y, dir.x);
  vec3 up = normalize(vec3(-slope * uSee.z * dir, 1.)); float row = mix(aRow.x, aRow.y, x);
  float tip = 1. - clamp(row / .7, 0., 1.), tail = 1. - clamp((aRow.z - row) / .3, 0., 1.), round_ = mix(sqrt(max(0., 1. - tip * tip * .85)) * (1. - .22 * tail * tail), 1., uSee.y);
  vec3 p = mix(aBack.xyz, aFront.xyz, x) + vec3(side * a.z * aBack.w * round_, .12) + up * min(a.w, ghost ? 1. : mix(.88, 2., uSee.z)) * aFront.w; // what stands on the roof rises only close up
  vNormal = vec3(dir * b.x + side * b.y, 0.) + up * b.z; vPoint = vec3(a.x * aModel.z + a.y, a.z, a.w); vRow = vec3(row, aRow.z - row, ghost ? 1. : 0.); vColor = aColor;
  vStrong = strong(); vKind = ivec3(style, code % 8, int(aColor.a)); gl_Position = seen(p, ghost && marked(${INSIDE}) ? -1e5 : lift());
}`;
const BODY_F = HEAD + `
uniform vec4 uPaint[${4 * KINDS}];
in vec3 vPoint; in vec3 vNormal; in vec3 vRow; flat in vec4 vColor; flat in ivec3 vKind; flat in float vStrong; out vec4 color;
float within(float x, float a, float b, float f) { return b > a ? clamp((x - a) / f + .5, 0., 1.) * clamp((b - x) / f + .5, 0., 1.) : 0.; }
void main() {
  int bits = vKind.z; bool live = (bits & ${LIVE}) != 0; float night = uSee.w; vec3 paint = vColor.rgb;
  if (vRow.z > .5) {
    float a = (bits & ${PICKED}) != 0 ? .85 : live ? .5 : .36, nose = step(vRow.x, .8) * step(1.5, vRow.x + vRow.y);
    color = vec4(mix(mix(paint, vec3(1.), .08 + .14 * night), vec3(.1, .13, .15), nose * .5) * (.78 + .22 * smoothstep(.35, .75, vNormal.z)) * a, a) * vStrong; return;
  }
  int k = vKind.x * 4, what = vKind.y; vec4 A = uPaint[k], B = uPaint[k + 1], D = uPaint[k + 2], E = uPaint[k + 3];
  vec3 n = normalize(vNormal), f = max(fwidth(vPoint), vec3(1e-4)); float x = vPoint.x, y = vPoint.y * E.y, z = vPoint.z * E.z, fy = f.y * E.y, fz = f.z * E.z;
  // Close up: pale body, dark glass, a band and a roof stripe in the line's color.
  vec3 body = mix(vec3(.955, .945, .915), vec3(.80, .83, .85), live ? 0. : .35), dark = vec3(.17, .195, .215), pane = vec3(.10, .15, .185), c = body; float glow = 0., own = 0., glass = 0.;
  if (what == ${MATERIAL.SIDE}) {
    own = max(within(z, A.x, A.y, fz), E.x > 0. ? within(z, -9., E.x, fz) : 0.);
    float at = mod(x, B.z) - B.z * .5, clear = mix(within(at, -.5 * B.z * B.w, .5 * B.z * B.w, f.x), B.w, smoothstep(.25, .6, f.x / B.z)), number = floor(x / B.z);
    float rows = max(within(z, A.z, A.w, fz), within(z, B.x, B.y, fz)); glass = rows * clear;
    if (D.x > 0.) { float to = abs(mod(x - D.y + D.x * .5, D.x) - D.x * .5), gate = within(to, -1., D.z, f.x) * within(z, .6, max(A.w, B.y) + .12, fz), leaf = within(to, .1, D.z - .12, f.x); glass = mix(glass, rows * leaf, gate); body = mix(body, body * .8, gate * (1. - leaf * .5)); }
    glow = .72 + .28 * fract(sin(number * 12.9 + float(vKind.x) * 7.1) * 43758.5);
  } else if (what == ${MATERIAL.ROOF}) {
    float s = mix(E.y * .4, D.w, uSee.z); own = within(y, -s, s, fy); if (!live) { float hem = max(.3, .11 * E.y * (1. - uSee.z)); own -= within(y, -s + hem, s - hem, fy); } own = max(own, 0.);
  } else if (what == ${MATERIAL.GLASS}) { glass = 1.; glow = .1; } else if (what == ${MATERIAL.DARK}) { body = dark; own = (1. - uSee.z) * step(.6, n.z); } else if (what == ${MATERIAL.LINE}) own = 1.;
  c = mix(mix(body, paint, own), pane, glass);
  float shade = .64 + .42 * max(0., dot(n, vec3(-.447, .497, .745))); vec3 cold = (bits & ${PICKED}) != 0 ? vec3(.38, .40, .45) : vec3(.17, .20, .29);
  vec3 lit = mix(c * shade, c * cold * (shade + .15) + paint * own * .62 + vec3(1., .80, .46) * glass * glow * 1.02, night);
  if (what == ${MATERIAL.LAMP}) lit = (bits & ${FRONT}) != 0 ? vec3(1., .97, .86) : (bits & ${BACK}) != 0 ? vec3(.86, .10, .07) * (.8 + .2 * night) : dark * mix(1., .3, night);
  // From afar: all in the line's color with a dark nose. Timetable only: the roof is hollow.
  float up = smoothstep(.35, .75, n.z), width = max(f.y, 1e-3), fu = max(fwidth(vRow.x), 1e-3), nose = clamp((.8 - vRow.x) / fu + .5, 0., 1.) * step(1.5, vRow.x + vRow.y);
  vec3 plain = paint * mix(shade * 1.02, .80 + .28 * up, night); if (!live) plain = mix(plain, mix(vec3(.97, .96, .93), paint * .18 + vec3(.03, .05, .09), night), .88 * up * within(vPoint.y, -.25, .25, width) * clamp((vRow.x - 1.1) / fu + .5, 0., 1.) * clamp((vRow.y - .3) / fu + .5, 0., 1.));
  plain = mix(plain, mix(vec3(.09, .12, .145), vec3(1., .96, .82), night), nose * .92);
  color = vec4(mix(plain, lit, uSee.y), 1.) * vStrong;
}`;

// What lies on the ground around a train: its shadow, a thin rim that lifts it off its line, a ferry's wake, the ring of the picked train, light at night.
const GROUND_V = CAR + `
out vec3 vPlace; flat out vec4 vSize; flat out vec2 vShade; flat out int vMarks; flat out vec3 vTint; flat out float vStrong;
void main() {
  int v = gl_VertexID; float x = v == 1 || v == 2 || v == 4 ? 1. : 0., y = v == 2 || v == 4 || v == 5 ? 1. : -1., row = x > .5 ? aRow.y : aRow.x, w = aBack.w, h = aFront.w;
  vec3 axis = aFront.xyz - aBack.xyz; vec2 own = axis.xy / max(length(axis.xy), 1e-3), side = normalize(x > .5 ? aWay.zw : aWay.xy); side = vec2(-side.y, side.x);
  float margin = max(max(h * 1.3, (marked(${PICKED}) ? 13. : 5.) * uSee.x), h * 2.2 * uSee.w), out_ = x > .5 ? 1. : -1., head = row < 1e-3 ? 1. : 0., last = aRow.z - row < 1e-3 ? 1. : 0.;
  float beam = max(margin, marked(${BOAT}) ? 0. : uSee.w * max(6. * w, 30.)), wake = margin + aRow.w * 3.2 * aRow.z * w, more = head * beam + last * wake + (1. - max(head, last)) * (marked(x > .5 ? ${SEAM2} : ${SEAM}) ? w * uSee.z * ${SEAMS / 2} : 0.);
  vec3 p = (x > .5 ? aFront.xyz : aBack.xyz) + vec3(own * out_ * more + side * y * (w * .5 + margin + last * aRow.w * w), .1);
  vPlace = vec3(-row * w + head * more, -(aRow.z - row) * w + last * more, y * (w * .5 + margin + last * aRow.w * w)); vSize = vec4(w, h, aRow.w, aRow.z * w);
  bool turned = aRow.y > aRow.x; vec2 f = turned ? -own : own; vec2 sun = vec2(.55, -.62) * h * .75; vShade = vec2(dot(sun, f), dot(sun, vec2(-f.y, f.x)) * (turned ? -1. : 1.));
  vStrong = strong(); vMarks = int(aColor.a); vTint = aColor.rgb; gl_Position = seen(p, marked(${PICKED + INSIDE}) ? 1e9 : lift() + w * .25);
}`;
const GROUND_F = HEAD + `
in vec3 vPlace; flat in vec4 vSize; flat in vec2 vShade; flat in int vMarks; flat in vec3 vTint; flat in float vStrong; out vec4 color;
float off(vec3 p, float r) { vec2 q = vec2(max(p.x, p.y), abs(p.z) - vSize.x * .5) + r; return length(max(q, 0.)) - r; }
void main() {
  float night = uSee.w, px = uSee.x, h = vSize.y, far = 1. - uSee.y, d = off(vPlace, vSize.x * .4 * far), soft = max(fwidth(d), 1e-4);
  float s = off(vPlace - vec3(vShade.x, -vShade.x, vShade.y), vSize.x * .25), dusk = (1. - smoothstep(-.35 * h, .75 * h, s)) * .42 * (1. - .75 * night);
  vec4 c = vec4(.04, .09, .13, 1.) * dusk; bool chosen = (vMarks & ${PICKED}) != 0, inside = (vMarks & ${INSIDE}) != 0; if (inside) c *= 0.;
  if (vSize.z > .02 && vPlace.y > 0.) { // the wake
    float b = vPlace.y / vSize.w, edge = abs(vPlace.z) / vSize.x, arm = exp(-pow((edge - .42 - b * .34) * 7., 2.)), churn = exp(-edge * edge * 9.) * exp(-b * 3.5), foam = (arm * .75 * exp(-b * 1.5) + churn * .6) * (1. - smoothstep(1.8, 3.1, b)) * vSize.z;
    c = mix(c, vec4(1.), foam * .85); c.rgb *= mix(1., mix(1., .42, night), foam);
  }
  float rim = clamp((1.15 * px - d) / soft + .5, 0., 1.) * (1. - smoothstep(7., 13., vSize.x / px)) * .92; if (inside) rim *= mix(.3, 1., clamp((d + .3 * px) / soft + .5, 0., 1.)); c = c * (1. - rim) + vec4(mix(vec3(1.), inside ? vec3(.5, .55, .62) : vec3(.03, .06, .11), night), 1.) * rim;
  if (chosen) { // white, then dark, then a soft rim in the line's color: clear on any ground
    float thin = (vMarks & ${RIDDEN}) != 0 ? .45 : 1., ink = clamp((5. * thin * px - d) / soft + .5, 0., 1.), white = clamp((3.2 * thin * px - d) / soft + .5, 0., 1.), rim = .55 * (1. - smoothstep(4. * px, 12. * px, d)); c = mix(c, vec4(vTint, 1.), rim); c = mix(c, vec4(mix(vec3(.05, .11, .15), vec3(.02, .04, .08), night), 1.), ink); c = mix(c, vec4(1.), white);
  } else if (!inside) {
    float a = max(vPlace.x, 0.), pool = exp(-max(d, 0.) / (h * .8)) * mix(.17, .3, uSee.y), reach = max(6. * vSize.x, 30.), beam = vPlace.x > 0. && vSize.w > 0. ? exp(-3.2 * a / reach) * (1. - smoothstep(.75, 1., a / reach)) * (1. - smoothstep(.35, 1., abs(vPlace.z) / (vSize.x * .5 + a * .32))) * .5 : 0.;
    float edge = 1. - smoothstep(.7, 1., max(d, 0.) / max(max(h * 1.3, 5. * px), h * 2.2)); c.rgb += night * (vec3(1., .72, .36) * pool * edge + ((vMarks & ${BOAT}) != 0 ? vec3(0.) : vec3(1., .94, .76) * beam));
  }
  c *= vStrong; if (c.a + c.r + c.g < .004) discard; color = c;
}`;

// Lamps at night: white ahead, red behind.
const LAMP_V = CAR + `
uniform vec3 uView; out vec2 vAt; flat out vec4 vLight;
void main() {
  int v = gl_VertexID % 6; bool tail = gl_VertexID > 5, turned = aRow.y > aRow.x; vAt = vec2(v == 1 || v == 2 || v == 4 ? 1. : -1., v == 2 || v == 4 || v == 5 ? 1. : -1.);
  if (!marked(tail ? ${BACK} : ${FRONT}) || marked(${INSIDE})) { gl_Position = vec4(0., 0., 2., 1.); return; }
  bool front = tail == turned; vec3 at = front ? aFront.xyz : aBack.xyz, dir = normalize(aFront.xyz - aBack.xyz) * (front ? 1. : -1.); at += vec3(0., 0., aFront.w * .38);
  float facing = clamp(dot(dir, uView) * .9 + .45, .12, 1.), size = max(aBack.w * (tail ? 1. : 1.4) * (marked(${BOAT}) ? .4 : 1.), (tail ? 3. : 3.6) * uSee.x), dim = mix(.55, 1., uSee.y) * strong();
  vLight = tail ? vec4(1., .10, .06, .8 * facing * dim) : vec4(1., .95, .80, .85 * facing * dim); vec4 c = seen(at, lift() + size * .6);
  c.xy += vAt * size * vec2(length(vec3(uM[0][0], uM[1][0], uM[2][0])), length(vec3(uM[0][1], uM[1][1], uM[2][1]))); gl_Position = c;
}`;
const LAMP_F = HEAD + `
in vec2 vAt; flat in vec4 vLight; out vec4 color;
void main() { float d = length(vAt), a = max(0., 1. - d); color = vec4(vLight.rgb * (a * a * a * .8 + smoothstep(.22, .1, d) * .5) * vLight.a * uSee.w, 0.); }`;
