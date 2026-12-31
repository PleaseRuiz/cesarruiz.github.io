// The Bay's bridges and a few towers as models built in code, drawn as one MapLibre custom layer: solid parts, see-through parts (ropes, shadows, the
// glow on the water), lamps, and the lamps' reflections. Four draw calls at most; everything stays on the graphics card, only a few numbers change.
// Places are from OpenStreetMap (pier outlines and road center lines), sizes from the bridge authorities' and Wikipedia's figures. Heights are metres above the sea.
const C = 40075016.686, TAU = 2 * Math.PI, STRIDE = 40, SITES = 26;
const SOLID = 0, GLASS = 1, ROPE = 2, SHADE = 3, GLOW = 4, ROUND = 5;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
const east = lng => lng / 360 * C, north = lat => Math.asinh(Math.tan(lat * Math.PI / 180)) / TAU * C;

// --- building the models -----------------------------------------------------------------------------------------------------
// paint: { c: [r, g, b], glow: how strongly it is lit at night 0..1, warm: how orange that light is 0..1, kind }
const paint = (hex, glow = 0, warm = 1, kind = SOLID) => ({ c: [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)], glow: glow * 255, warm: warm * 127, kind });
const ORANGE = paint('#c8432c', .3), TOWER = paint('#c8432c', .95), ROAD = paint('#83888a', .3), CONCRETE = paint('#cfc9bb', .16), PALE = paint('#e4e2da', .3, .5), STEEL = paint('#a6b1b5', .16), GRAY = paint('#b4bec1', .34, .7),
  WHITE = paint('#f4f4ef', .8, .35), GREEN = paint('#8b9c94', .14), IRON = paint('#5d6468', .1), DARK = paint('#3c4347');
const LAMP = [255, 196, 120], COOL = [255, 240, 214], RED = [255, 40, 24];

function models() {
  const sites = [], solid = [[], [], []], clear = [[], []], lamps = []; // solid: always drawn; piers and beams, not from afar; small parts, not on weak phones either
  let room = 1 << 15, data = new ArrayBuffer(room * STRIDE), f = new Float32Array(data), b = new Uint8Array(data), n = 0, now = 0, k = 1, ox = 0, oy = 0;

  /** Starts a new model with its own origin. from: the zoom at which it appears; ground: it stands on the terrain, whatever its height; beyond: only seen past the end of the drawn ground; tall, reach: its size, to skip it when out of view. */
  const site = (name, lng, lat, o = {}) => { now = sites.length; k = Math.cos(lat * Math.PI / 180); ox = east(lng); oy = north(lat); sites.push({ name, p: [lng, lat], x: ox, y: oy, k, from: 0, ground: false, tall: 100, reach: 100, ...o }); };
  const frame = () => { const x = ox, y = oy, c = k; return ([lng, lat]) => [(east(lng) - x) * c, (north(lat) - y) * c]; };

  function vertex(at, off, nx, ny, nz, p, half, least) {
    if (n === room) { room *= 2; const more = new ArrayBuffer(room * STRIDE); new Uint8Array(more).set(b); data = more; f = new Float32Array(data); b = new Uint8Array(data); }
    const i = n * 10, j = n * STRIDE + 28; f[i] = at[0]; f[i + 1] = at[1]; f[i + 2] = at[2]; f[i + 3] = off[0]; f[i + 4] = off[1]; f[i + 5] = off[2]; f[i + 6] = half;
    b[j] = p.c[0]; b[j + 1] = p.c[1]; b[j + 2] = p.c[2]; b[j + 3] = p.glow; b[j + 4] = Math.round(nx * 127); b[j + 5] = Math.round(ny * 127); b[j + 6] = Math.round(nz * 127); b[j + 7] = p.warm; b[j + 8] = now; b[j + 9] = p.kind; b[j + 10] = least * 100;
    return n++;
  }
  const quad = (list, a, b2, c, d) => list.push(a, b2, c, a, c, d);
  const unit = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
  const cross = (a, b2) => [a[1] * b2[2] - a[2] * b2[1], a[2] * b2[0] - a[0] * b2[2], a[0] * b2[1] - a[1] * b2[0]];

  /** A straight bar from a to b: w wide (level), h deep, tapering to w2, h2. way: which direction "wide" points for an upright bar. fine: 0 always drawn, 1 not from afar, 2 a small part. least: never thinner than twice this many pixels. */
  function bar(a, b2, w, h, p, { w2 = w, h2 = h, way, fine = 0, least = .42, caps = false } = {}) {
    const d = unit([b2[0] - a[0], b2[1] - a[1], b2[2] - a[2]]), u = way && Math.abs(d[2]) > .3 ? unit(cross(cross(d, [...way, 0]), d)) : unit([-d[1], d[0], 0]), v = cross(d, u), list = solid[fine], half = Math.min(w, h) / 2, base = [];
    const o = (x, y, big) => { const e = x * (big ? w2 : w) / 2, g = y * (big ? h2 : h) / 2; return [u[0] * e + v[0] * g, u[1] * e + v[1] * g, u[2] * e + v[2] * g]; };
    for (const [x, y, x1, y1, m] of [[1, -1, 1, 1, u], [1, 1, -1, 1, v], [-1, 1, -1, -1, u.map(q => -q)], [-1, -1, 1, -1, v.map(q => -q)]])
      quad(list, vertex(a, o(x, y), ...m, p, half, least), vertex(a, o(x1, y1), ...m, p, half, least), vertex(b2, o(x1, y1, 1), ...m, p, half, least), vertex(b2, o(x, y, 1), ...m, p, half, least));
    if (caps) { for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) base.push(vertex(b2, o(x, y, 1), ...d, p, half, least)); quad(list, ...base); }
  }
  /** A flat bar in a side wall, seen from both sides: out is the way the wall faces. */
  function strip(a, b2, w, p, out, least) {
    const d = unit([b2[0] - a[0], b2[1] - a[1], b2[2] - a[2]]), n3 = [...out, 0], v = cross(d, n3).map(x => x * w / 2), m = v.map(x => -x), V = (at, o) => vertex(at, o, out[0], out[1], .35, p, w / 2, least); quad(solid[2], V(a, v), V(a, m), V(b2, m), V(b2, v));
  }
  /** An upright post on (x, y), way pointing along its width. */
  const post = (x, y, z0, z1, w, d, way, p, o) => bar([x, y, z0], [x, y, z1], w, d, p, { way, caps: true, ...o });

  /** Something standing on an outline, floor by floor: rings [height, scale]; turned by `turn` radians. Smooth walls when round. */
  function stack(shape, rings, p, { x = 0, y = 0, turn = 0, round = false, top = p, least = .5 } = {}) {
    const c = Math.cos(turn), s = Math.sin(turn), pts = shape.map(([a, e]) => [a * c - e * s, a * s + e * c]), m = pts.length, half = Math.min(...pts.map(q => Math.hypot(...q)));
    for (let r = 1; r < rings.length; r++) {
      const [z0, k0] = rings[r - 1], [z1, k1] = rings[r], lean = (k0 - k1) * half / Math.max(.01, z1 - z0);
      if (z1 === z0) continue;
      for (let i = 0; i < m; i++) {
        const A = pts[i], B = pts[(i + 1) % m], flat = unit([B[1] - A[1], A[0] - B[0], 0]), side = q => { const e = round ? unit([...q, 0]) : flat; return unit([e[0], e[1], lean]); }, P = (q, z, g) => vertex([x, y, z], [q[0] * g, q[1] * g, 0], ...side(q), p, half * Math.max(g, .1), least);
        quad(solid[0], P(A, z0, k0), P(B, z0, k0), P(B, z1, k1), P(A, z1, k1));
      }
    }
    const [z, g] = rings[rings.length - 1]; if (g < .05) return;
    const mid = vertex([x, y, z], [0, 0, 0], 0, 0, 1, top, half * g, least), ring = pts.map(q => vertex([x, y, z], [q[0] * g, q[1] * g, 0], 0, 0, 1, top, half * g, least)); for (let i = 0; i < m; i++) solid[0].push(mid, ring[i], ring[(i + 1) % m]);
  }
  const box = (w, d) => [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
  const oval = (rx, ry, m, power = 2) => Array.from({ length: m }, (_, i) => { const a = i / m * TAU, c = Math.cos(a), s = Math.sin(a), r = (Math.abs(c) ** power + Math.abs(s) ** power) ** (-1 / power); return [c * r * rx, s * r * ry]; });

  /** A line on the map to build along, in metres from the model's origin. */
  function path(points) {
    const here = frame(), at = points.map(here), cum = [0]; for (let i = 1; i < at.length; i++) cum.push(cum[i - 1] + Math.hypot(at[i][0] - at[i - 1][0], at[i][1] - at[i - 1][1]));
    const len = cum[cum.length - 1], heading = i => { i = clamp(i, 0, at.length - 2); return unit([at[i + 1][0] - at[i][0], at[i + 1][1] - at[i][1]]); };
    /** The point at distance s, `side` metres to the right, and the direction there, turning gently through each corner. */
    const go = (s, side = 0) => {
      let i = 0; while (i < at.length - 2 && s > cum[i + 1]) i++;
      const h = heading(i), t = s - cum[i], l = cum[i + 1] - cum[i], near = Math.min(25, l / 2); let d = h;
      if (t < near && i > 0) { const g = heading(i - 1), q = .5 - t / near / 2; d = unit([mix(h[0], g[0], q), mix(h[1], g[1], q)]); } else if (l - t < near && i < at.length - 2) { const g = heading(i + 1), q = .5 - (l - t) / near / 2; d = unit([mix(h[0], g[0], q), mix(h[1], g[1], q)]); }
      return { x: at[i][0] + h[0] * t + d[1] * side, y: at[i][1] + h[1] * t - d[0] * side, d, out: [d[1], -d[0]] };
    };
    const near = q => { const [x, y] = here(q); let best = [1e18, 0]; for (let i = 1; i < at.length; i++) { const a = at[i - 1], h = heading(i - 1), t = clamp((x - a[0]) * h[0] + (y - a[1]) * h[1], 0, cum[i] - cum[i - 1]), m = Math.hypot(a[0] + h[0] * t - x, a[1] + h[1] * t - y); if (m < best[0]) best = [m, cum[i - 1] + t]; } return best; };
    const stops = (s0, s1, step) => { const o = [s0, s1], m = Math.max(1, Math.round((s1 - s0) / step)); for (let i = 1; i < m; i++) o.push(s0 + (s1 - s0) * i / m); for (const c of cum) for (const e of [-25, 0, 25]) if (c + e > s0 + 4 && c + e < s1 - 4 && c > 0 && c < len) o.push(c + e); return o.sort((a, c) => a - c).filter((v, i, l) => !i || v - l[i - 1] > 3 || v === s1); };
    return { go, len, near, stops };
  }
  /** A height that runs smoothly through [distance, height] marks. */
  const profile = marks => s => {
    let i = 0; while (i < marks.length - 2 && s > marks[i + 1][0]) i++;
    const slope = j => j <= 0 || j >= marks.length - 1 ? (marks[clamp(j, 0, marks.length - 2) + 1][1] - marks[clamp(j, 0, marks.length - 2)][1]) / (marks[clamp(j, 0, marks.length - 2) + 1][0] - marks[clamp(j, 0, marks.length - 2)][0]) : (marks[j + 1][1] - marks[j - 1][1]) / (marks[j + 1][0] - marks[j - 1][0]);
    const [a, za] = marks[i], [c, zc] = marks[i + 1], l = c - a, t = clamp((s - a) / l, 0, 1), u = 1 - t; return za * u * u * (1 + 2 * t) + zc * t * t * (3 - 2 * t) + l * t * u * (slope(i) * u - slope(i + 1) * t);
  };

  /** A slab along a path: a deck, a chord, a rail. z is its top; deep may change along the way. */
  function slab(way, s0, s1, z, wide, deep, p, { side = 0, top = p, step = 80, fine = 0, least = .55 } = {}) {
    const depth = typeof deep === 'function' ? deep : () => deep, beside = typeof side === 'function' ? side : () => side, rows = way.stops(s0, s1, step).map(s => {
      const q = way.go(s, beside(s)), [e, g] = q.out, w = wide / 2, h = depth(s) / 2, at = [q.x, q.y, z(s) - h], o = (x, y) => [e * w * x, g * w * x, h * y], half = Math.max(w, h * .6), V = (x, y, nx, ny, nz, c) => vertex(at, o(x, y), nx, ny, nz, c, half, least);
      return [V(-1, 1, 0, 0, 1, top), V(1, 1, 0, 0, 1, top), V(1, 1, e, g, 0, p), V(1, -1, e, g, 0, p), V(1, -1, 0, 0, -1, p), V(-1, -1, 0, 0, -1, p), V(-1, -1, -e, -g, 0, p), V(-1, 1, -e, -g, 0, p)];
    });
    for (let i = 1; i < rows.length; i++) for (let j = 0; j < 8; j += 2) quad(solid[fine], rows[i - 1][j], rows[i - 1][j + 1], rows[i][j + 1], rows[i][j]);
    for (const [r, flip] of [[rows[0], 1], [rows[rows.length - 1], 0]]) flip ? quad(solid[fine], r[2], r[7], r[6], r[3]) : quad(solid[fine], r[7], r[2], r[3], r[6]);
  }
  /** Two side walls of steel lattice between a lower and an upper line, w apart. */
  function truss(way, s0, s1, low, high, w, panel, p, { thick = 1, across = false, step = across ? panel : 110 } = {}) {
    const m = Math.max(2, Math.round((s1 - s0) / panel)), dot = (i, side, line) => { const s = s0 + (s1 - s0) * i / m, q = way.go(s, side); return [q.x, q.y, line(s)]; };
    for (const side of [-w / 2, w / 2]) {
      slab(way, s0, s1, low, thick, thick, p, { side, step, least: .4, fine: 1 }); slab(way, s0, s1, high, thick, thick, p, { side, step, least: .4, fine: across ? 0 : 1 });
      for (let i = 0; i < m; i++) { const { out } = way.go(s0 + (s1 - s0) * (i + .5) / m), o = side < 0 ? out.map(x => -x) : out; i % 2 ? strip(dot(i, side, high), dot(i + 1, side, low), thick * .85, p, o, .3) : strip(dot(i, side, low), dot(i + 1, side, high), thick * .85, p, o, .3); strip(dot(i, side, low), dot(i, side, high), thick * .7, p, o, .27); }
    }
    if (across) for (let i = 0; i <= m; i++) bar(dot(i, -w / 2, high), dot(i, w / 2, high), thick * .6, thick * .6, p, { fine: 2, least: .2 });
  }
  /** A thin rope, seen through: when it is thinner than a pixel it fades instead of flickering. gap: how far apart the ropes hang. */
  function rope(a, c, r, p, gap) {
    const q = { ...p, kind: ROPE, warm: p.warm }, d = unit([c[0] - a[0], c[1] - a[1], c[2] - a[2]]), u = Math.abs(d[2]) > .9 ? [1, 0, 0] : unit([-d[1], d[0], 0]), v = cross(d, u);
    for (const e of [u, v]) { const o = e.map(x => x * r), m = o.map(x => -x), i = vertex(a, m, ...cross(e, d), q, r, clamp(gap / 40, .1, 1)); vertex(a, o, ...cross(e, d), q, r, clamp(gap / 40, .1, 1)); vertex(c, o, ...cross(e, d), q, r, clamp(gap / 40, .1, 1)); vertex(c, m, ...cross(e, d), q, r, clamp(gap / 40, .1, 1)); quad(clear[1], i, i + 1, i + 2, i + 3); }
  }
  /** A main cable through points, six-sided. */
  function cable(points, r, p) {
    const rows = points.map((q, i) => { const a = points[Math.max(0, i - 1)], c = points[Math.min(points.length - 1, i + 1)], d = unit([c[0] - a[0], c[1] - a[1], c[2] - a[2]]), u = unit([-d[1], d[0], 0]), v = cross(d, u); return Array.from({ length: 5 }, (_, j) => { const t = j / 5 * TAU, e = [0, 1, 2].map(x => u[x] * Math.cos(t) + v[x] * Math.sin(t)); return vertex(q, e.map(x => x * r), ...e, p, r, .5); }); });
    for (let i = 1; i < rows.length; i++) for (let j = 0; j < 5; j++) quad(solid[0], rows[i - 1][j], rows[i - 1][(j + 1) % 5], rows[i][(j + 1) % 5], rows[i][j]);
  }
  /** size: metres across; gap: metres to the next one, so that far away a row of lamps keeps an even brightness; wet: it shows in the water below. */
  const lamp = (x, y, z, color, size, gap, wet = false) => lamps.push([x, y, z, color === RED ? size * 1.7 : size, gap, color, now, wet ? 1 : 0]);
  const lampRow = (way, s0, s1, z, step, sides, color = LAMP, o = {}) => { const m = Math.max(1, Math.round((s1 - s0) / step)); for (let i = 0; i <= m; i++) for (const side of o.zigzag ? [sides[i % sides.length]] : sides) { const s = s0 + (s1 - s0) * i / m, q = way.go(s, side); lamp(q.x, q.y, z(s) + 8, color, 7, step / sides.length, o.wet !== false); } };
  /** By day the bridge's shadow on the water, a little to the southeast; by night the light it sheds there. */
  function water(way, s0, s1, z, wide) {
    for (const [kind, w, shift] of [[SHADE, wide * 1.15, .45], [GLOW, wide * 1.6 + 46, 0]]) {
      const p = { c: kind === SHADE ? [8, 44, 60] : [255, 178, 96], glow: 0, warm: 0, kind }, rows = way.stops(s0, s1, 200).map(s => { const q = way.go(s), h = z(s) * shift, at = [q.x + h * .75, q.y - h * .66, .8]; return [-1, 0, 1].map(e => vertex(at, [q.out[0] * w / 2 * e, q.out[1] * w / 2 * e, 0], 0, 0, e ? 0 : 1, p, w / 2, .5)); });
      for (let i = 1; i < rows.length; i++) for (const j of [0, 1]) quad(clear[0], rows[i - 1][j], rows[i - 1][j + 1], rows[i][j + 1], rows[i][j]);
    }
  }
  /** Piers under a deck at the given distances. */
  const piers = (way, list, z, w, d, p, o = {}) => { for (const s of list) { const q = way.go(s, o.side || 0); post(q.x, q.y, -4, z(s), w, d, q.out, p, { w2: w * (o.taper || 1), fine: 1, ...o }); if (o.foot) post(q.x, q.y, -4, o.foot[2], o.foot[0], o.foot[1], q.out, CONCRETE, { fine: 1 }); } };
  const every = (a, c, step) => { const m = Math.max(1, Math.round((c - a) / step)); return Array.from({ length: m + 1 }, (_, i) => a + (c - a) * i / m); };

  /** Cables and ropes of a suspension bridge. marks: distance and height where each cable is held; low: how far above the deck it hangs in the main span; pearls: a lamp every so many metres. */
  function hang(way, marks, z, side, r, p, gap, low, pearls) {
    for (const e of [-side, side]) {
      const pts = [];
      for (let i = 1; i < marks.length; i++) {
        const [a, za] = marks[i - 1], [c, zc] = marks[i], l = c - a, main = za > z(a) + 30 && zc > z(c) + 30, sag = main ? (za + zc) / 2 - z((a + c) / 2) - low : l * l / 14000 * 1.15, at = s => { const t = (s - a) / l; return mix(za, zc, t) - 4 * sag * t * (1 - t); };
        for (const s of every(a, c, l / (main ? 28 : 12))) { if (i > 1 && s === a) continue; const q = way.go(s, e); pts.push([q.x, q.y, at(s)]); }
        for (const s of every(a, c, gap).slice(1, -1)) if (at(s) > z(s) + 2.5) { const q = way.go(s, e); rope([q.x, q.y, z(s)], [q.x, q.y, at(s)], .16, p, gap); }
        if (pearls) for (const s of every(a, c, pearls).slice(1)) { const q = way.go(s, e); lamp(q.x, q.y, at(s) + 1, COOL, 5.5, pearls, true); }
      }
      cable(pts, r, p);
    }
  }

  // --- the Golden Gate Bridge: towers 227 m high, 1,280 m apart, side spans of 343 m, the road about 75 m up
  {
    site('Golden Gate Bridge', -122.478562, 37.8197585, { tall: 230, reach: 1700 });
    const way = path([[-122.4745, 37.8064], [-122.475042, 37.806984], [-122.475594, 37.807496], [-122.476663, 37.808244], [-122.476971, 37.808625], [-122.477208, 37.809041], [-122.477293, 37.80926], [-122.4774, 37.80994], [-122.477518, 37.810956], [-122.477891, 37.814014], [-122.479233, 37.825503], [-122.479599, 37.828592], [-122.479702, 37.829489], [-122.479852, 37.830713], [-122.479966, 37.831144], [-122.480157, 37.831559], [-122.480429, 37.831946], [-122.4809, 37.8324]]);
    const S = q => way.near(q)[1], t1 = S([-122.477891, 37.814014]), t2 = S([-122.479233, 37.825503]), s1 = S([-122.477518, 37.810956]), s2 = S([-122.4774, 37.80994]), n1 = S([-122.479599, 37.828592]), n2 = S([-122.479702, 37.829489]), mid = (t1 + t2) / 2;
    const z = profile([[0, 52], [s2 - 150, 63], [s2, 66], [s1, 67.5], [t1, 72], [mid, 78], [t2, 72], [n1, 67.5], [n2, 65.5], [way.len, 47]]), under = s => z(s) - 7.6, H = 13.7;
    slab(way, 0, way.len, z, 27.4, 1.6, ORANGE, { top: ROAD }); truss(way, s2, n2, under, s => z(s) - 1, 27, 15.2, ORANGE, { thick: 1.3 });
    truss(way, n2, way.len - 30, under, s => z(s) - 1, 20, 12, ORANGE); truss(way, 0, s2 - 20, s => z(s) - 5, s => z(s) - 1, 20, 12, ORANGE);
    for (const t of [t1, t2]) {
      const q = way.go(t), leg = (e, z0, z1, w, d) => { const g = way.go(t, e * H); post(g.x, g.y, z0, z1, w, d, q.out, TOWER, { least: .5 }); }, tie = (z0, h, d) => bar([way.go(t, -H).x, way.go(t, -H).y, z0], [way.go(t, H).x, way.go(t, H).y, z0], d, h, TOWER, { least: .3 });
      for (const e of [-1, 1]) { leg(e, 6, 62, 10, 16); leg(e, 62, 110, 8.6, 14); leg(e, 110, 149, 7.6, 12); leg(e, 149, 187, 6.6, 10); leg(e, 187, 225, 5.6, 8.4); leg(e, 225, 227.4, 4.4, 6.5); const g = way.go(t, e * H); lamp(g.x, g.y, 230, RED, 9, 200); }
      tie(110, 9, 9); tie(149, 8.5, 8); tie(187, 8, 7); tie(221, 8, 6); tie(20, 5, 9); tie(58, 5, 9);
      for (const [a, c] of [[20, 58]]) for (const e of [-1, 1]) bar([way.go(t, -H * e).x, way.go(t, -H * e).y, a], [way.go(t, H * e).x, way.go(t, H * e).y, c], 4, 4, TOWER, { least: .3 });
      stack(oval(26, 14, 16, 3), [[-5, 1], [t === t1 ? 5 : 3, 1]], CONCRETE, { x: q.x, y: q.y, turn: Math.atan2(q.out[1], q.out[0]) }); post(q.x, q.y, 0, 13, 42, 20, q.out, CONCRETE);
    }
    hang(way, [[s1, 71], [t1, 226], [t2, 226], [n1, 71]], z, H, .62, ORANGE, 15.24, 3);
    for (const [s, foot] of [[s1, 3], [s2, 3], [n1, 3], [n2, 30]]) for (const e of [-1, 1]) { const q = way.go(s, e * 15.5); post(q.x, q.y, foot - 6, z(s) + 6, 9.6, 5, q.d, CONCRETE); post(q.x, q.y, z(s) + 6, z(s) + 11, 7, 3.6, q.d, CONCRETE); }
    for (const [a, c, h] of [[s2 - 100, s2 - 4, 4], [n1 + 5, n2 - 5, 10]]) { const q = way.go((a + c) / 2); post(q.x, q.y, -4, z(a) - h, 34, c - a, q.out, CONCRETE); }
    const arch = s => mix(16, 60, 1 - ((s - (s1 + s2) / 2) / ((s1 - s2) / 2 - 4)) ** 2); // the arch over Fort Point
    for (const e of [-9, 9]) { for (const lift of [0, -4]) slab(way, s2 + 4, s1 - 4, s => arch(s) + lift, 1.8, 1.8, ORANGE, { side: e, step: 9, least: .3, fine: 1 }); for (const s of every(s2 + 4, s1 - 4, 11)) { const q = way.go(s, e); bar([q.x, q.y, arch(s) - 4], [q.x, q.y, under(s)], .9, .9, ORANGE, { way: q.out, fine: 2, least: .22 }); } }
    for (const s of [...every(n2 + 45, way.len - 25, 48), ...every(40, s2 - 130, 45)]) for (const e of [-8, 8]) { const q = way.go(s, e); post(q.x, q.y, 20, under(s), 2.2, 5, q.out, ORANGE, { least: .3, fine: 1 }); }
    lampRow(way, 20, way.len - 20, z, 45.7, [-12, 12]); water(way, t1 - 200, t2 + 40, z, 27);
  }

  // --- the Bay Bridge, west half: two suspension bridges end to end, two decks, a concrete anchorage between them
  {
    site('Bay Bridge west', -122.37786, 37.79819, { tall: 165, reach: 2100 });
    const way = path([[-122.39536, 37.78317], [-122.39185, 37.78546], [-122.390551, 37.78634], [-122.366, 37.80926]]), S = q => way.near(q)[1], [w1, w2, w3, w4, w5, w6, w7] = [[-122.390535, 37.786357], [-122.385823, 37.790753], [-122.380648, 37.795588], [-122.37786, 37.79819], [-122.37508, 37.800787], [-122.3699, 37.805622], [-122.367135, 37.808202]].map(S);
    const z = profile([[0, 13], [w1, 56], [w2, 69], [w3, 76], [w4, 78], [w5, 76], [w6, 70], [w7, 62], [way.len, 61]]), low = s => z(s) - 9.2, H = 10.6;
    slab(way, 0, way.len, z, 20.5, 1.4, GRAY, { top: ROAD }); slab(way, 0, way.len, low, 20.5, 1.4, GRAY, { top: ROAD, least: .3 }); truss(way, w1, w7, s => low(s) - .6, s => z(s) - .2, 21, 18.3, GRAY, { thick: 1.1 });
    for (const t of [w2, w3, w5, w6]) {
      const q = way.go(t), P = (e, h) => { const g = way.go(t, e * mix(12.6, H, h / 160)); return [g.x, g.y, h]; }, X = [14, 42, 64, 88, 112, 135, 156];
      for (const e of [-1, 1]) { bar(P(e, 8), P(e, 158), 5.4, 8.6, GRAY, { w2: 3.6, h2: 5.6, way: q.out, caps: true, least: .5 }); lamp(...P(e, 161), RED, 9, 200); }
      for (let i = 1; i < X.length; i++) { if (i !== 3) for (const e of [-1, 1]) bar(P(-e, X[i - 1]), P(e, X[i]), 1.9, 2.2, GRAY, { least: .24 }); if (i !== 2) bar(P(-1, X[i]), P(1, X[i]), 2.4, 3, GRAY, { least: .24 }); }
      post(q.x, q.y, -4, 11, 31, 12, q.out, CONCRETE);
    }
    { const q = way.go(w4); post(q.x, q.y, -4, low(w4) - 2, 34, 58, q.out, CONCRETE, { w2: 28, h2: 44, least: .6 }); for (const e of [-1, 1]) { const g = way.go(w4, e * 12.6); post(g.x, g.y, low(w4) - 4, 85, 4, 22, q.out, CONCRETE); } const a = way.go(w1); post(a.x, a.y, -4, low(w1) - 1, 31, 26, a.out, CONCRETE); }
    hang(way, [[w1, 60], [w2, 158], [w3, 158], [w4, 84], [w5, 158], [w6, 158], [w7, 66]], z, H, .5, GRAY, 18.3, 4, 9.1);
    piers(way, every(30, w1 - 40, 44), low, 20, 2.4, CONCRETE); piers(way, [S([-122.388451, 37.788303])], low, 20, 5, GRAY);
    lampRow(way, 10, w7, z, 55, [-9, 9], LAMP, { zigzag: true }); lampRow(way, w1, w7, s => low(s) - 10, 34, [-10.8, 10.8], LAMP); water(way, w1 + 120, w7 - 40, z, 26);
  }

  // --- the Bay Bridge, east half: one white tower with a single looped cable, then the long skyway to Oakland
  {
    site('Bay Bridge east', -122.358506, 37.815265, { tall: 165, reach: 2900 });
    const up = path([[-122.3657, 37.8096], [-122.363962, 37.811202], [-122.363652, 37.81151], [-122.36261, 37.812646], [-122.361787, 37.813436], [-122.360846, 37.814138], [-122.360446, 37.814388], [-122.354543, 37.817746], [-122.353834, 37.818081], [-122.352946, 37.818436], [-122.352181, 37.818687], [-122.351399, 37.818896], [-122.350605, 37.819066], [-122.349796, 37.819194], [-122.33308, 37.821635], [-122.330473, 37.821948], [-122.327757, 37.822189], [-122.3256, 37.82236]]);
    const down = path([[-122.3657, 37.80955], [-122.363778, 37.811311], [-122.362978, 37.812074], [-122.362153, 37.812763], [-122.361316, 37.813371], [-122.360432, 37.813932], [-122.354804, 37.81715], [-122.354254, 37.817444], [-122.353088, 37.817964], [-122.352486, 37.818182], [-122.351874, 37.818373], [-122.350932, 37.81861], [-122.34999, 37.818781], [-122.333602, 37.821178], [-122.330629, 37.821561], [-122.327715, 37.821831], [-122.3256, 37.82199]]);
    const T = [-122.358506, 37.815265], heights = []; let mast;
    for (const way of [up, down]) {
      const t = way.near(T)[1], w2 = t - 180, e2 = t + 385, z = profile([[0, 60], [w2 - 330, way === up ? 60 : 53], [w2, 52], [t, 51.5], [e2, 49], [e2 + 1000, 39], [e2 + 2100, 20], [way.len - 200, 7.5], [way.len, 5]]); heights.push([way, z, t, w2, e2]);
      slab(way, 0, way.len, z, 25.4, s => s > e2 ? mix(5.4, 9, Math.abs(((s - e2) / 160 % 1) - .5) ** 2 * 4 * (s < e2 + 2250 ? 1 : 0)) * (s > e2 + 2250 ? .6 : 1) : 5.4, PALE, { top: ROAD, step: 40 });
      piers(way, every(e2 + 160, e2 + 2240, 160), s => z(s) - 6, 9, 6.6, PALE, { taper: 1.35, foot: [19, 15, 3] }); piers(way, every(e2 + 2330, way.len - 260, 72), s => z(s) - 3, 14, 2.6, PALE); piers(way, every(60, w2 - 60, 60), s => z(s) - 4, 12, 3, PALE); piers(way, [w2, e2], s => z(s) - 5, 20, 7, PALE);
      lampRow(way, 80, way.len - 60, z, 58, [-11.5, 11.5], COOL, { zigzag: true }); water(way, t - 60, way.len - 420, z, 26);
    }
    const [way, z, t, w2, e2] = heights[0], g = way.go(t), out = g.out, q = { x: 0, y: 0 }, O = Math.abs(out[0] * -g.x + out[1] * -g.y), axis = (s, side) => { const p = way.go(s, O + side); return [p.x, p.y]; };
    for (const a of [-1, 1]) for (const c of [-1, 1]) { const at = (h, k0) => [q.x + (g.d[0] * a + out[0] * c) * k0, q.y + (g.d[1] * a + out[1] * c) * k0, h]; bar(at(0, 4.6), at(160, 2.7), 6.2, 6.2, WHITE, { w2: 3.4, h2: 3.4, way: out, caps: true, least: .4 }); }
    for (let h = 14; h < 156; h += 12) post(q.x, q.y, h, h + 3, mix(8, 4.5, h / 160), mix(8, 4.5, h / 160), out, WHITE, { fine: 2 });
    post(q.x, q.y, -4, 4, 26, 24, out, CONCRETE); lamp(q.x, q.y, 163, RED, 9, 200); mast = O + 12.4;
    for (const s of every(w2, e2, 30)) { if (Math.abs(s - t) > 10) bar([...axis(s, 13 - O), z(s) - 2.6], [...axis(s, O - 13), z(s) - 2.6], 8, 3.6, PALE, { least: .2, fine: 1 }); }
    for (const e of [-1, 1]) for (const [end, dip] of [[w2, 14], [e2, 46]]) { // from the top of the tower the cable spreads to the outer edge of each deck
      const l = Math.abs(end - t), at = f0 => { const s = mix(t, end, f0); return [...axis(s, e * mix(1.2, mast, Math.min(1, f0 * 1.12) ** .85)), mix(159, z(end) + 1, f0) - 4 * dip * f0 * (1 - f0)]; };
      cable(every(0, 1, 1 / 20).map(at), .45, WHITE); for (const f0 of every(0, 1, 10 / l).slice(2, -1)) { const c = at(f0), a = [...axis(mix(t, end, f0), e * mast), z(mix(t, end, f0))]; if (c[2] > a[2] + 3) rope(a, c, .14, WHITE, 10); }
      for (const f0 of every(0, 1, 12 / l).slice(1)) lamp(...at(f0), COOL, 5, 12, true);
    }
  }

  // --- Richmond to San Rafael: two cantilever bridges with a dip between them, joined by lattice spans
  {
    site('Richmond-San Rafael Bridge', -122.442, 37.9348, { tall: 95, reach: 3400 });
    const way = path([[-122.477756, 37.942559], [-122.472261, 37.941564], [-122.468955, 37.94087], [-122.465742, 37.939976], [-122.462827, 37.93909], [-122.455175, 37.936692], [-122.453034, 37.936098], [-122.451668, 37.935799], [-122.449724, 37.935485], [-122.448037, 37.935321], [-122.433898, 37.934362], [-122.414382, 37.933071], [-122.406241, 37.932461], [-122.4052, 37.93236]]);
    const a = 3031, c = 4586, z = profile([[0, 5], [800, 12], [1500, 24], [2300, 53], [a, 70], [3500, 56], [3830, 47], [4150, 50], [c, 57], [5300, 34], [5980, 17], [way.len, 6]]), low = s => z(s) - 7;
    slab(way, 0, way.len, z, 12.5, 1.2, STEEL, { top: ROAD }); slab(way, 200, way.len, low, 12.5, 1, STEEL, { top: ROAD, least: .3 });
    truss(way, 1447, a - 327, s => low(s) - 2, z, 13.5, 14.5, STEEL); truss(way, a + 327, c - 327, s => low(s) - 2, z, 13.5, 14.5, STEEL); truss(way, c + 327, 5981, s => low(s) - 2, z, 13.5, 14.5, STEEL);
    for (const m of [a, c]) {
      const bump = s => { const d = Math.abs(Math.abs(s - m) - 163); return Math.max(0, 1 - d / 120) ** 1.4; };
      truss(way, m - 327, m + 327, s => low(s) - 2 - 8 * bump(s), s => z(s) + 3 + 5 * smooth(327, 200, Math.abs(s - m)) + 17 * bump(s), 14, 14.5, STEEL, { thick: 1.3, across: true });
      for (const e of [-163, 163]) for (const o of [-7, 7]) { const q = way.go(m + e, o); post(q.x, q.y, 6, low(m + e) - 8, 3, 7, q.out, STEEL); lamp(q.x, q.y, z(m + e) + 27, RED, 8, 200); }
      piers(way, [m - 163, m + 163], () => 7, 24, 13, CONCRETE); piers(way, [m - 327, m + 327], s => low(s) - 2, 15, 4, STEEL, { foot: [20, 8, 5] });
    }
    for (const [s0, s1, step] of [[1447 + 89.5, a - 416, 89.5], [a + 417, c - 417, 90], [c + 416, 5981, 89]]) piers(way, every(s0, s1, step), s => low(s) - 2, 14, 2.6, STEEL, { foot: [18, 6, 4] });
    piers(way, every(30, 1440, 30.5), s => (s > 200 ? low(s) : z(s)) - 1, 11, 1.4, CONCRETE, { least: .15 }); piers(way, every(5990, way.len - 20, 30.5), s => low(s) - 1, 11, 1.4, CONCRETE, { least: .15 });
    lampRow(way, 20, way.len - 20, z, 61, [-5.5, 5.5], LAMP, { zigzag: true }); water(way, 120, way.len - 150, z, 15);
  }

  // --- San Mateo to Hayward: a raised western part of steel boxes over the ship channel, then eight kilometres of low trestle
  {
    site('San Mateo-Hayward Bridge', -122.21, 37.5982, { tall: 60, reach: 5700 });
    const way = path([[-122.263184, 37.57294], [-122.245127, 37.589397], [-122.244516, 37.589875], [-122.243368, 37.590553], [-122.242358, 37.590975], [-122.241826, 37.591144], [-122.235983, 37.592887], [-122.232547, 37.593958], [-122.155733, 37.616789]]);
    const m = 1424, z = profile([[0, 6], [250, 11], [m - 400, 40], [m, 48.5], [m + 400, 40], [2900, 9], [3150, 6], [way.len, 5.5]]), haunch = s => 4.2 + 3.4 * Math.max(0, 1 - Math.abs(Math.abs(s - m) - 114.5) / 90);
    slab(way, 0, 2950, z, 26, 1.3, PALE, { top: ROAD }); slab(way, 2950, way.len, z, 27, 1.5, PALE, { top: ROAD, step: 400 }); slab(way, 571, 2300, s => z(s) - 1, 15, haunch, STEEL, { step: 30, least: .3 });
    piers(way, [m - 114.5, m + 114.5], s => z(s) - 8, 16, 6, CONCRETE, { foot: [26, 14, 4] }); piers(way, [...every(63, 571, 63.5), ...every(660, m - 229, 89), ...every(m + 229, 2280, 89), ...every(2343, 2940, 62)], s => z(s) - 3, 17, 3.2, CONCRETE);
    piers(way, every(2975, way.len - 20, 36), s => z(s) - 1.2, 24, 1.1, CONCRETE, { least: .12 });
    lampRow(way, 20, way.len - 20, z, 76, [0], LAMP); water(way, 40, way.len - 60, z, 28); for (const e of [-114.5, 114.5]) { const q = way.go(m + e, 12); lamp(q.x, q.y, 53, RED, 6, 200); }
  }

  // --- the Dumbarton Bridge, and the old railroad bridge beside it
  {
    site('Dumbarton Bridge', -122.1172, 37.5068, { tall: 40, reach: 1900 });
    const way = path([[-122.130057, 37.497972], [-122.128852, 37.498905], [-122.128021, 37.499505], [-122.1143, 37.508741], [-122.113251, 37.509487], [-122.112445, 37.510112], [-122.111283, 37.511086], [-122.110729, 37.511592], [-122.109838, 37.512455], [-122.109323, 37.512987], [-122.108831, 37.513537], [-122.108392, 37.514102]]), m = way.len / 2, z = profile([[0, 5], [350, 8], [m - 380, 25], [m, 31], [m + 380, 25], [way.len - 350, 8], [way.len, 5]]);
    slab(way, 0, way.len, z, 26, 1.2, PALE, { top: ROAD }); slab(way, 300, way.len - 300, s => z(s) - 1, 17, 2.8, PALE, { least: .3 });
    piers(way, [m - 52, m + 52], s => z(s) - 3, 17, 4, CONCRETE, { foot: [25, 12, 3] }); piers(way, [...every(30, 420, 28), ...every(460, m - 120, 46), ...every(m + 120, way.len - 460, 46), ...every(way.len - 420, way.len - 30, 28)], s => z(s) - 2, 16, 2, CONCRETE);
    lampRow(way, 20, way.len - 20, z, 58, [-11, 11], LAMP, { zigzag: true }); water(way, 250, way.len - 250, z, 28);
    const rail = path([[-122.120463, 37.49042], [-122.111685, 37.496302], [-122.107798, 37.498907], [-122.10516, 37.500674]]), r0 = rail.near([-122.11171, 37.49628])[1], r1 = rail.near([-122.1078, 37.4989])[1], level = () => 5.5;
    slab(rail, 0, rail.len, level, 5, 1.2, IRON, { step: 400, least: .35 }); piers(rail, every(10, r0 - 10, 24), level, 4.6, 1, IRON, { least: .12 }); piers(rail, every(r1 + 10, rail.len - 10, 24), level, 4.6, 1, IRON, { least: .12 });
    const cut = every(r0, r1, 57); for (let i = 1; i < cut.length; i++) truss(rail, cut[i - 1] + 1, cut[i] - 1, () => 5.5, s => 7.5 + 6.5 * Math.min(1, (28 - Math.abs(s - (cut[i - 1] + cut[i]) / 2)) / 9), 6, 7.2, IRON, { thick: .7, step: 8 }); piers(rail, cut, level, 7, 3, CONCRETE);
  }

  // --- Carquinez Strait: the suspension bridge of 2003 and the steel cantilever bridge of 1958
  {
    site('Carquinez Bridge', -122.2259, 38.061, { tall: 128, reach: 1100 });
    const way = path([[-122.228339, 38.052458], [-122.227273, 38.05327], [-122.22667, 38.053862], [-122.226425, 38.054208], [-122.226011, 38.055005], [-122.225943, 38.055351], [-122.225925, 38.055968], [-122.225941, 38.05622], [-122.226354, 38.061184], [-122.226682, 38.065942], [-122.22675, 38.0665]]), S = q => way.near(q)[1], t1 = S([-122.226138, 38.057753]), t2 = S([-122.226599, 38.064298]), s0 = t1 - 147, s1 = t2 + 181;
    const z = profile([[0, 47], [s0, 49], [t1, 50], [(t1 + t2) / 2, 53], [t2, 52], [s1, 50], [way.len, 43]]);
    slab(way, 0, way.len, z, 27, 3, PALE, { top: ROAD }); hang(way, [[s0, 52], [t1, 124], [t2, 124], [s1, 54]], z, 13.8, .4, PALE, 12.4, 3);
    for (const t of [t1, t2]) { const q = way.go(t), P = (e, h) => { const g = way.go(t, e * mix(17.5, 13.8, h / 125)); return [g.x, g.y, h]; }; for (const e of [-1, 1]) { bar(P(e, 0), P(e, 126), 5.4, 7.6, PALE, { w2: 4, h2: 5, way: q.out, caps: true, least: .5 }); lamp(...P(e, 128), RED, 8, 200); } for (const h of [42, 120]) bar(P(-1, h), P(1, h), 5, 6, PALE, { least: .3 }); post(q.x, q.y, -4, 4, 38, 9, q.out, CONCRETE); }
    piers(way, every(20, s0 - 10, 45), s => z(s) - 3, 14, 3, PALE); lampRow(way, 10, way.len - 10, z, 50, [-12, 12], LAMP, { zigzag: true }); water(way, t1 - 90, t2 + 60, z, 28);
    const old = path([[-122.228025, 38.052208], [-122.226021, 38.053623], [-122.22552, 38.054072], [-122.225246, 38.05441], [-122.225005, 38.054839], [-122.224857, 38.055223], [-122.22476, 38.055646], [-122.224759, 38.056229], [-122.22518, 38.061189], [-122.225576, 38.065532], [-122.2257, 38.0665]]), O = q => old.near(q)[1], p1 = O([-122.224888, 38.057691]), c1 = O([-122.225148, 38.060707]), c2 = O([-122.225183, 38.061125]), p2 = O([-122.22546, 38.064124]), a = O([-122.22477, 38.056308]), c = O([-122.225577, 38.065485]);
    const y = profile([[0, 48], [a, 50], [(c1 + c2) / 2, 53], [c, 52], [old.len, 49]]), peak = s => Math.max(...[p1, c1, c2, p2].map(p => Math.max(0, 1 - Math.abs(s - p) / 115) ** 1.5), s > c1 && s < c2 ? 1 : 0), foot = s => y(s) - 5 - 11 * peak(s);
    slab(old, 0, old.len, y, 17, 1.3, STEEL, { top: ROAD }); truss(old, a, c, foot, s => y(s) + 9 + 21 * peak(s), 18, 15, STEEL, { thick: 1.4, across: true });
    for (const s of [p1, c1, c2, p2]) for (const e of [-9, 9]) { const q = old.go(s, e); post(q.x, q.y, 8, foot(s), 4, 6, q.out, STEEL); lamp(q.x, q.y, y(s) + 32, RED, 7, 200); } piers(old, [p1, c1, c2, p2], () => 9, 27, 9, CONCRETE); piers(old, [a, c], foot, 18, 4, CONCRETE); piers(old, every(25, a - 30, 45), s => y(s) - 1, 14, 3, STEEL);
    lampRow(old, 10, old.len - 10, y, 50, [-7, 7], LAMP, { zigzag: true }); water(old, p1 - 90, p2 + 60, y, 20);
  }

  // --- Benicia to Martinez: two road bridges with the railroad bridge of 1930 between them, which the Capitol Corridor crosses
  let rail;
  {
    site('Benicia-Martinez Bridge', -122.1228, 38.041, { tall: 78, reach: 1500 });
    const old = path([[-122.117152, 38.032018], [-122.117223, 38.032676], [-122.117341, 38.033129], [-122.117624, 38.033809], [-122.117937, 38.034325], [-122.118131, 38.034584], [-122.128714, 38.047692], [-122.129643, 38.048912], [-122.129878, 38.04926]]), feet = [[-122.12748, 38.046137], [-122.126677, 38.045138], [-122.125691, 38.043916], [-122.124705, 38.042696], [-122.123717, 38.041471], [-122.122724, 38.040249], [-122.121745, 38.039029], [-122.120761, 38.037808], [-122.119772, 38.036582]].map(q => old.near(q)[1]).sort((a, c) => a - c);
    const y = profile([[0, 17], [feet[0], 47], [feet[4], 54], [feet[8], 50], [old.len, 28]]), first = feet[0] - 128, last = feet[8] + 110; slab(old, 0, old.len, y, 21, 1.4, GREEN, { top: ROAD }); truss(old, first, last, s => y(s) - 11, s => y(s) - 1.2, 15, 13.4, GREEN, { thick: 1.3 });
    piers(old, feet, s => y(s) - 11, 24, 5, CONCRETE, { taper: .8, foot: [28, 17, 5] }); piers(old, [first, last, 50, 100], s => y(s) - 6, 18, 3, CONCRETE);
    const way = path([[-122.11676, 38.031725], [-122.116714, 38.033654], [-122.116754, 38.034549], [-122.116837, 38.035096], [-122.116992, 38.035767], [-122.117119, 38.036173], [-122.11735, 38.036756], [-122.117609, 38.037292], [-122.117956, 38.037875], [-122.118378, 38.038467], [-122.126179, 38.04858], [-122.126262, 38.048762], [-122.127701, 38.050641], [-122.1282, 38.05105], [-122.1291, 38.0514]]), z = profile([[0, 15], [500, 43], [1300, 54], [1900, 49], [way.len, 28]]), span = every(330, 2190, 165);
    slab(way, 0, way.len, z, 25, s => { const d = Math.min(...span.map(p => Math.abs(s - p))); return mix(4.4, 10.5, Math.max(0, 1 - d / 75) ** 2); }, PALE, { top: ROAD, step: 33 }); piers(way, span, s => z(s) - 8, 9, 6, PALE, { taper: 1.3, foot: [20, 17, 4] }); piers(way, [60, 130, 200, 265], s => z(s) - 4, 9, 4, PALE);
    rail = path([[-122.12869, 38.0492], [-122.128534, 38.048812], [-122.12812, 38.04819], [-122.121088, 38.039052], [-122.120461, 38.038239], [-122.118455, 38.035631], [-122.11823, 38.035307], [-122.118071, 38.03502], [-122.117841, 38.034481], [-122.11771, 38.0337]]); rail.site = now; rail.z = profile([[0, 17], [150, 25], [1700, 25], [rail.len, 20]]);
    const l0 = rail.near([-122.121088, 38.039052])[1], l1 = rail.near([-122.120461, 38.038239])[1], cut = [...every(l0 - 1120, l0, 160), ...every(l1, l1 + 320, 160)]; slab(rail, 0, rail.len, rail.z, 9.5, 1.6, IRON); piers(rail, cut, s => rail.z(s) - 1, 12, 4, CONCRETE, { foot: [17, 11, 4] }); piers(rail, [70, l0 - 1150, l1 + 365, l1 + 410], s => rail.z(s) - 1, 8, 3, IRON);
    for (let i = 1; i < cut.length; i++) { const a = cut[i - 1] + 1.5, c = cut[i] - 1.5, lift = Math.abs(cut[i - 1] - l0) < 1; truss(rail, a, c, rail.z, s => rail.z(s) + .5 + (lift ? 14 : 19) * Math.min(1, Math.min(s - a, c - s) / 20), 9.5, lift ? 11.2 : 13, IRON, { thick: 1.1, across: true }); }
    for (const s of [l0, l1]) { const at = (e, h) => { const q = rail.go(s + (s === l0 ? -4 : 4), e * 5.6); return [q.x, q.y, h]; }, w = rail.go(s).out; for (const e of [-1, 1]) { bar(at(e, 4), at(e, 74), 2.6, 7, IRON, { h2: 4, way: w, caps: true }); lamp(...at(e, 76), RED, 6, 200); } for (const h of [44, 58, 72]) bar(at(-1, h), at(1, h), 3, 3, IRON, { least: .25 }); }
    for (const [w, f0] of [[old, y], [way, z]]) { lampRow(w, 10, w.len - 10, f0, 58, [-9, 9], LAMP, { zigzag: true }); water(w, 330, w === way ? 2150 : w.len - 330, f0, 23); } water(rail, 200, rail.len - 260, rail.z, 11);
  }

  // --- the Antioch Bridge: narrow, highest over the ship channel near the south shore
  {
    site('Antioch Bridge', -121.75157, 38.0297, { tall: 52, reach: 1500 });
    const way = path([[-121.751526, 38.016734], [-121.751613, 38.042715]]), m = 900, z = profile([[0, 7], [200, 15], [m - 300, 40], [m, 47], [m + 350, 41], [2000, 21], [2700, 7], [way.len, 5]]);
    slab(way, 0, way.len, z, 13.4, 1, PALE, { top: ROAD }); slab(way, 60, way.len - 60, s => z(s) - 1, 7, 3.4, paint('#8d5f48', .1), { least: .3 }); piers(way, [...every(80, m - 200, 82), m - 70, m + 70, ...every(m + 200, way.len - 60, 82)], s => z(s) - 4, 9, 2.6, CONCRETE, { taper: .75, foot: [13, 9, 2] });
    lampRow(way, 20, way.len - 20, z, 90, [0], LAMP); water(way, 340, 1440, z, 15);
  }

  // --- towers, each standing on the drawn ground
  {
    site('Sutro Tower', -122.452853, 37.755241, { ground: true, tall: 298, reach: 40 }); // three legs, narrowest at two thirds, banded red and white
    const red = paint('#b8402e', .1), white = paint('#ece8e0', .12), wide = h => h < 150 ? mix(26.4, 10.6, smooth(-60, 165, h) * 1.13 - .13) : mix(10.6, 17.5, (h - 150) / 82), at = (i, h) => { const a = Math.PI + i * TAU / 3; return [Math.cos(a) * wide(h), Math.sin(a) * wide(h), h]; }, L = [-12, 26, 57, 88, 119, 150, 177, 205, 232];
    for (let i = 0; i < 3; i++) {
      for (let j = 1; j < L.length; j++) { bar(at(i, L[j - 1]), at(i, L[j]), 3.2, 3.2, j % 2 ? red : white, { way: [1, 0], least: .42 }); if (j > 1 && j < 9) { bar(at(i, L[j]), at((i + 1) % 3, L[j]), 1.6, 4.4, j % 2 ? white : red, { least: .25 }); if (j > 5) bar(at(i, L[j - 1]), at((i + 1) % 3, L[j]), .7, .7, white, { fine: 2, least: .15 }); } lamp(...at(i, L[j]), RED, 7, 60); }
      const [x, y] = at(i, 232), top = [298, 289, 293][i]; bar([x, y, 232], [x, y, 262], 2.6, 2.6, red, { way: [1, 0], least: .36 }); bar([x, y, 262], [x, y, top], 1.7, 1.7, white, { way: [1, 0], w2: .8, h2: .8, least: .3 }); lamp(x, y, top + 1, RED, 9, 200); lamp(x, y, 262, RED, 6, 60);
    }
  }
  {
    site('Transamerica Pyramid', -122.402786, 37.795166, { ground: true, tall: 260, reach: 45 });
    const turn = 8.9 * Math.PI / 180, wall = paint('#efece2', .4, .7, GLASS), cap = paint('#dcdedb', .95, .3), w = h => 47.4 * (1 - h / 268), way = [Math.cos(turn), Math.sin(turn)];
    stack(box(1, 1), [[-8, w(0) - 6], [9, w(0) - 6]], DARK, { turn }); for (let i = 0; i < 4; i++) for (let j = -2; j <= 2; j++) { const a = turn + i * Math.PI / 2, c = Math.cos(a), s = Math.sin(a), r = w(4) / 2, o = j * w(4) / 4.4; post(c * r - s * o, s * r + c * o, -8, 10, 2, 2, way, wall, { fine: 2 }); }
    stack(box(1, 1), [[9, w(9)], [200, w(200)]], wall, { turn }); stack(box(1, 1), [[200, w(200)], [256, w(256)], [260, .3]], cap, { turn });
    for (const e of [-1, 1]) bar([way[0] * e * (w(118) / 2 - 6), way[1] * e * (w(118) / 2 - 6), 112], [way[0] * e * 11, way[1] * e * 11, 214], 12, 8, wall, { way, w2: 5.5, h2: 7, caps: true }); lamp(0, 0, 261, [255, 246, 226], 13, 200);
  }
  {
    site('Salesforce Tower', -122.396927, 37.789776, { ground: true, tall: 326, reach: 40 });
    const body = paint('#cfdbe0', .5, .45, ROUND), crown = paint('#e6eef0', .95, .1), shape = oval(1, 1, 28, 3.4), turn = Math.PI / 4, r = h => 27.2 * (1 - .4 * smooth(90, 400, h) ** 1.05 - (h > 285 ? ((h - 285) / 41) ** 2 * .1 : 0)), rings = hs => hs.map(h => [h, r(h)]);
    stack(shape, rings([-8, 60, 110, 150, 185, 215, 245, 272]), body, { turn, round: true }); stack(shape, rings([272, 290, 305, 317, 326]), crown, { turn, round: true, top: DARK }); lamp(0, 0, 328, RED, 8, 200);
  }
  {
    site('Coit Tower', -122.405834, 37.802374, { ground: true, tall: 64, reach: 20, from: 11 });
    const cream = paint('#ebe5d4', .85, .75); stack(box(23, 22), [[-8, 1], [5, 1]], cream); stack(box(14, 14), [[5, 1], [12, 1]], cream); stack(oval(1, 1, 20), [[12, 5.6], [50, 5]], cream, { round: true }); stack(oval(1, 1, 20), [[50, 5.4], [59, 5.4]], paint('#b9b3a2', 1, .8), { round: true }); stack(oval(1, 1, 20), [[59, 5.6], [62, 5.4], [64, 4.6]], cream, { round: true });
  }
  {
    site('Ferry Building', -122.393604, 37.795443, { ground: true, tall: 83, reach: 20, from: 11 });
    const stone = paint('#dfdacb', .7, .7), turn = 36.2 * Math.PI / 180, face = paint('#fbf7e6', 1, .5); let last = -6; for (const [w, h] of [[11.6, 43.5], [10.6, 50.5], [8, 54.2], [6.4, 60.5], [5, 64.5]]) { stack(box(w, w), [[last, 1], [h, 1]], stone, { turn }); last = h; }
    stack(oval(1, 1, 12), [[64.5, 1.8], [68, 1.5], [70, .5]], stone, { round: true }); bar([0, 0, 70], [0, 0, 83], .5, .5, STEEL, { way: [1, 0], least: .3 });
    for (let i = 0; i < 4; i++) { const a = turn + i * Math.PI / 2, c = Math.cos(a), s = Math.sin(a), ring = Array.from({ length: 16 }, (_, j) => { const t = j / 16 * TAU; return [c * 5.95 - s * Math.cos(t) * 3.4, s * 5.95 + c * Math.cos(t) * 3.4, 33 + Math.sin(t) * 3.4]; }).map(q => vertex(q, [0, 0, 0], c, s, 0, face, 3, 0)); for (let j = 1; j < 15; j++) solid[0].push(ring[0], ring[j], ring[j + 1]); bar([c * 6.1, s * 6.1, 33], [c * 6.1, s * 6.1, 35.6], .4, .3, DARK, { way: [-s, c], fine: 2, least: 0 }); bar([c * 6.1, s * 6.1, 33], [c * 6.1 - s * 1.7, s * 6.1 + c * 1.7, 34], .4, .4, DARK, { fine: 2, least: 0 }); }
    lamp(0, 0, 71, COOL, 7, 200);
  }
  {
    site('Campanile', -122.257832, 37.87206, { ground: true, tall: 93.6, reach: 20, from: 11 });
    const granite = paint('#ddd9cc', .65, .7), turn = 13 * Math.PI / 180, a = [Math.cos(turn), Math.sin(turn)], o = [-a[1], a[0]]; stack(box(11, 11), [[-8, 1], [58, .94], [59, 1], [61, 1]], granite, { turn }); stack(box(6.4, 6.4), [[61, 1], [70, 1]], paint('#8d8877', 1, .9), { turn });
    for (const x of [-1, -.34, .34, 1]) for (const y of [-1, -.34, .34, 1]) if (Math.abs(x) === 1 || Math.abs(y) === 1) post((a[0] * x + o[0] * y) * 4.4, (a[1] * x + o[1] * y) * 4.4, 61, 70, 1, 1, a, granite, { fine: 2, least: 0 });
    stack(box(11, 11), [[70, .98], [72.5, .98]], granite, { turn }); stack(box(8.6, 8.6), [[72.5, 1], [88, .16], [93.6, .02]], granite, { turn }); lamp(0, 0, 91, COOL, 5, 200);
  }

  // --- the cranes of the Port of Oakland, along the edges of its quays. Some booms are up, some reach out over a ship.
  for (const [name, a, c, count, color] of [['Outer Harbor', [-122.32215, 37.81085], [-122.3172, 37.81555], 7, '#e9ebe8'], ['Seventh Street', [-122.332, 37.8109], [-122.3246, 37.81025], 6, '#dfe5ea'], ['Seventh Street west', [-122.3408, 37.80685], [-122.3356, 37.8097], 4, '#dfe5ea'], ['Middle Harbor', [-122.3236, 37.79835], [-122.3085, 37.7945], 12, '#eceae2']]) {
    site(name + ' cranes', (a[0] + c[0]) / 2, (a[1] + c[1]) / 2, { ground: true, tall: 110, reach: 800, from: 12 });
    const line = path([a, c]), flip = name === 'Middle Harbor' ? 1 : -1, p = paint(color, .4, .6), blue = paint('#3f6d94', .3, .6);
    for (let i = 0; i < count; i++) {
      const g = line.go((i + .5 + .22 * Math.sin(i * 7.3)) / count * line.len), o = g.out.map(v => v * flip), w = g.d, P = (along, over, h) => [g.x + w[0] * along + o[0] * over, g.y + w[1] * along + o[1] * over, h], up = (i * 5 + count) % 3 > 0, B = (q, r, t, d, e) => bar(q, r, t, d, p, { way: w, least: .3, ...e });
      for (const x of [-9, 9]) { B(P(x, -4, -4), P(x, -4, 46), 1.8, 2.2); B(P(x, -34, -4), P(x, -34, 46), 1.8, 2.2); B(P(x, -34, 14), P(x, -4, 14), 1.6, 2.4); B(P(x, -34, 14), P(x, -4, 44), 1, 1, { fine: 2, least: .2 }); B(P(x * .45, -58, 47), P(x * .45, 0, 47), 1.6, 2.8); B(P(x, -4, 46), P(x * .3, -9, 76), 1.4, 1.4); }
      for (const y of [-4, -34]) B(P(-9, y, 45), P(9, y, 45), 1.8, 2.6); B(P(-9, -4, 3), P(9, -4, 3), 2.2, 2.4, { fine: 2 }); B(P(-9, -34, 3), P(9, -34, 3), 2.2, 2.4, { fine: 2 }); B(P(-3, -9, 76), P(3, -9, 76), 1.6, 1.6, { fine: 2 });
      const tip = up ? P(0, 13, 108) : P(0, 62, 47), root = P(0, 0, 47); B(root, tip, 6.5, 2.4, { least: .4 }); B(P(0, -9, 76), up ? P(0, 6, 78) : P(0, 36, 49), .7, .7, { fine: 2, least: .2 }); B(P(0, -9, 76), P(0, -56, 49), .7, .7, { fine: 2, least: .2 }); bar(P(0, -44, 52), P(0, -30, 52), 7, 6, blue, { caps: true, least: .2 });
      lamp(tip[0], tip[1], tip[2] + 1, RED, 6, 200); for (const x of [-7, 7]) lamp(...P(x, -4, 43), [255, 222, 170], 9, 30); lamp(...P(0, -20, 44), [255, 222, 170], 9, 30);
    }
  }

  // --- the tall buildings of three downtowns, as plain boxes on their hills. They show only from so far away that the streets under them are no longer drawn
  // (`beyond`). Middle east and north, width, depth, turn, height, from the buildings in scenery/detail.
  for (const [name, lng, lat, text] of [
    ['San Francisco', -122.3995, 37.7905, '369,-82,36,40,45,243,-377,178,79,64,76,237,291,-10,48,33,45,196,646,-527,33,21,47,213,433,-305,34,39,46,195,135,263,55,57,39,180,199,1,52,38,44,182,460,-14,20,43,45,180,-77,-106,46,29,44,178,-12,444,73,10,8,170,-200,-81,50,50,9,178,438,311,53,35,44,168,-156,-9,38,33,9,174,59,144,55,44,9,170,30,1,58,49,45,169,656,-453,32,24,49,183,-278,-191,33,36,8,168,107,23,42,36,45,159,-292,-495,37,37,44,167,181,399,62,32,9,156,119,79,61,39,45,155,330,142,59,43,46,151,-338,-146,56,38,10,162,-66,237,19,19,53,150,-106,230,19,18,53,150,-316,12,27,23,11,161,-1009,-569,42,21,11,170,207,81,47,37,45,146,185,160,48,39,45,146,83,-218,47,45,44,149,-161,-461,25,33,45,152,44,235,39,33,9,142,290,535,12,63,9,141,-503,264,39,39,8,164,204,305,43,44,9,137,392,80,49,36,47,135,-432,-583,111,76,44,144,169,-135,36,31,44,136,389,-363,28,36,45,145,588,-387,27,35,45,147,652,-374,33,28,45,145,444,147,35,42,45,130,779,-119,35,35,45,131,504,-514,31,45,45,153,84,500,76,13,9,127,190,518,76,11,9,127,245,41,38,40,45,126,699,-45,41,48,45,128,-316,-427,62,19,0,136,2,-191,38,55,46,129,-284,102,19,33,9,131,-219,-421,19,48,43,133,-1599,-1489,79,24,9,141,-113,-141,42,41,45,129,-837,-625,56,86,8,138,-85,374,41,36,9,120,-460,205,38,34,9,139,-1733,-1533,30,47,9,137,22,570,65,34,9,118,-1664,-1867,51,38,45,131,-433,-468,61,46,42,129,641,-201,39,37,50,121,-867,-312,84,26,10,148,122,201,62,33,44,115,713,-125,36,35,45,117,-35,112,27,27,8,114,408,-58,57,40,46,114,118,-180,29,46,45,115,-276,343,43,29,9,115,-1274,-1046,24,23,9,129,-1616,-1673,50,51,45,125,-415,519,39,64,9,118'],
    ['Oakland', -122.2695, 37.8065, '474,387,57,41,79,116,-38,-340,52,24,64,125,100,196,59,28,63,114,4,-19,46,21,63,116,386,130,60,36,64,105,-599,-257,30,28,63,113,478,255,127,29,45,102,-299,-405,62,41,62,113,373,-57,46,46,63,98,-452,-146,34,34,64,103,-485,-212,34,34,63,103,-248,-337,45,46,20,104,-354,-4,78,34,62,101,977,-862,62,24,57,89,-273,-131,59,49,64,99,29,-68,46,87,63,95,-120,-373,17,12,63,96,-115,-289,70,28,63,94,1205,147,33,25,27,77,308,423,82,29,79,83'],
    ['San Jose', -121.8895, 37.3345, '229,425,44,41,32,88,184,422,42,44,30,88,-185,-422,83,69,31,92,200,45,32,33,32,86,43,-815,67,35,30,81,218,-488,67,18,38,85,-59,168,40,20,30,81,372,382,21,14,30,77'],
  ]) {
    site(name + ' skyline', lng, lat, { ground: true, tall: 250, reach: 950, from: 12, beyond: true }); const v = text.split(',').map(Number), walls = ['#d9d4c7', '#c3cdd3', '#cfc6b8', '#b7c3cb'].map(c => paint(c, .5, .8, GLASS));
    for (let i = 0; i < v.length; i += 6) stack(box(v[i + 2], v[i + 3]), [[-30, 1], [v[i + 5], 1]], walls[(v[i + 2] + v[i + 5]) % 4], { x: v[i], y: v[i + 1], turn: v[i + 4] * Math.PI / 180 });
  }

  const total = [...solid, ...clear].reduce((a, l) => a + l.length, 0), index = new Uint32Array(total), starts = []; let at = 0; for (const l of [...solid, ...clear]) { starts.push(at); for (const i of l) index[at++] = i; } starts.push(at);
  const light = new ArrayBuffer(lamps.length * 28), lf = new Float32Array(light), lb = new Uint8Array(light); lamps.sort((a, c) => c[7] - a[7]).forEach((l, i) => { lf.set(l.slice(0, 5), i * 7); lb.set([...l[5], 255, l[6], 0, 0, 0], i * 28 + 20); });
  return { sites, rail, index, starts, points: new Uint8Array(data, 0, n * STRIDE), light, lamps: lamps.length, wet: lamps.filter(l => l[7]).length };
}

/** Where the drawn ground ends: MapLibre stops it short of the horizon. [how deep in the view that is, whether it is in the picture: 0 to 1] What lies beyond would hang in the sky. */
export function brink(map, { projectionMatrix: p }) {
  const { height, centerOffset, cameraToCenterDistance: cam, elevation, pixelsPerMeter } = map.transform, look = Math.max(.01, map.getPitch() * Math.PI / 180), end = p[14] / (1 + p[10]), up = cam * Math.cos(look) + elevation * pixelsPerMeter; // up: the camera above the sea
  return [end, smooth(0, .03 * cam, height / 2 + centerOffset.y - (end * Math.cos(look) - up) / Math.sin(look) / end * cam)]; // the edge of the sea's level, in pixels from the top of the window
}

// --- the layer ---------------------------------------------------------------------------------------------------------------
/** The landmarks. air(mood) -> [r, g, b]: the color of the sky at the horizon, 0 to 1. height(lngLat) -> drawn height of the ground in metres. guest() -> [lng, lat] | null: where the train is that the visitor rides with. deck(lngLat) in the result: drawn height of the railroad bridge at Benicia there, else 0, so that trains can ride on it. */
export function landmarksLayer({ map, height, air, guest = () => null }) {
  const made = models(), { sites } = made, items = new Float32Array(SITES * 4), glass = new Float32Array(SITES), m = new Float32Array(16), d = new Float64Array(16), planes = new Float64Array(20); let gl = null, kit = null, mood = 0, full = true, dirty = true, sampled = 0, last = 0;
  for (const s of sites) s.base = 0;
  const stale = () => { dirty = true; }, lost = () => { kit = null; }; // the page adds the layer again after the context is back, and it builds itself anew
  const listen = on => { for (const [name, f] of [['terrain', stale], ['moveend', stale], ['sourcedata', stale], ['webglcontextlost', lost]]) map[on ? 'on' : 'off'](name, f); };
  /** How much heights are stretched. Bridges: as much as the terrain is, so that they meet its hills, while towers keep their true height like the buildings around them. Both more from afar, where a true bridge would be a flat line. */
  const steep = () => map.terrain?.exaggeration ?? 1, rise = zoom => steep() * (1 + 1.5 * (1 - smooth(9, 13, zoom)));

  function build() {
    const program = (vs, fs) => {
      const p = gl.createProgram(); for (const [type, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s); gl.deleteShader(s); }
      gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw Error('landmarks: ' + gl.getProgramInfoLog(p) + gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join(''));
      const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const { name } = gl.getActiveUniform(p, i); u[name.replace('[0]', '')] = gl.getUniformLocation(p, name); } return { p, u };
    };
    const array = (bytes, stride, list) => { const vao = gl.createVertexArray(), buffer = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.STATIC_DRAW); list.forEach(([size, type, norm, at], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, type, norm, stride, at); }); return { vao, buffer }; };
    kit = { body: program(BODY_V, BODY_F), lamp: program(LAMP_V, LAMP_F), solid: array(made.points, STRIDE, [[3, gl.FLOAT, false, 0], [3, gl.FLOAT, false, 12], [1, gl.FLOAT, false, 24], [4, gl.UNSIGNED_BYTE, true, 28], [4, gl.BYTE, true, 32], [4, gl.UNSIGNED_BYTE, false, 36]]), index: gl.createBuffer() };
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, kit.index); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, made.index, gl.STATIC_DRAW); kit.light = array(made.light, 28, [[3, gl.FLOAT, false, 0], [2, gl.FLOAT, false, 12], [4, gl.UNSIGNED_BYTE, true, 20], [4, gl.UNSIGNED_BYTE, false, 24]]);
  }

  function render(context, args) {
    const zoom = map.getZoom(), c = map.getCenter(), lat = c.lat * Math.PI / 180, stretch = 1 / Math.cos(lat), unit = C / (512 * 2 ** zoom), px = unit / stretch, up = rise(zoom), cx = east(c.lng), cy = north(c.lat), a = args.defaultProjectionData.mainMatrix, k = stretch / C, x = cx / C + .5, y = .5 - cy / C;
    for (let r = 0; r < 4; r++) { d[r] = a[r] * k; d[4 + r] = -a[4 + r] * k; d[8 + r] = a[8 + r] * k; d[12 + r] = a[r] * x + a[4 + r] * y + a[12 + r]; } m.set(d);
    for (let i = 0; i < 4; i++) for (const [j, row, sign] of [[0, 0, 1], [4, 0, -1], [8, 1, 1], [12, 1, -1], [16, 0, 0]]) planes[j + i] = d[4 * i + 3] + sign * d[4 * i + row];
    if (dirty && performance.now() - sampled > 400) { dirty = false; sampled = performance.now(); for (const s of sites) if (s.ground) s.base = height(s.p) || 0; } else if (dirty && map.loaded()) map.triggerRepaint();
    const [end, haze] = brink(map, args), here = eye(), g = guest(), ride = g && [(east(g[0]) - cx) / stretch - here[0], (north(g[1]) - cy) / stretch - here[1]], now = performance.now(), step = Math.min(.1, (now - last) / 1000) * 1.6; last = now;
    let any = false; items.fill(0);
    sites.forEach((s, i) => { // which are in view and large enough to see
      const e = (s.x - cx) / stretch, n = (s.y - cy) / stretch, tall = s.tall * up / (s.ground ? steep() : 1), z = s.base + tall / 2, reach = Math.hypot(s.reach, tall / 2) + 60, w = Math.max(planes[16] * e + planes[17] * n + planes[18] * z + planes[19] + reach * Math.hypot(planes[16], planes[17], planes[18]) , 1e-9);
      if (zoom < s.from || Math.max(tall, s.reach) / px * d[15] / w < 2 || (s.beyond && (!haze || w < .7 * end))) return;
      for (let j = 0; j < 20; j += 4) if (planes[j] * e + planes[j + 1] * n + planes[j + 2] * z + planes[j + 3] < -reach * Math.hypot(planes[j], planes[j + 1], planes[j + 2])) return;
      if (s.ground && s.reach < 100) { // a tower between the eye and that train turns to glass
        const f = ride ? clamp(((e - here[0]) * ride[0] + (n - here[1]) * ride[1]) / (ride[0] ** 2 + ride[1] ** 2), 0, .98) : 0, hides = ride && Math.hypot(e - here[0] - f * ride[0], n - here[1] - f * ride[1]) < s.reach + 15 && here[2] * (1 - f) < s.base + tall, to = hides ? Math.fround(.84) : 0; // as the list of numbers keeps it, or it would never be reached
        if (glass[i] !== to) { glass[i] = to > glass[i] ? Math.min(to, glass[i] + step) : Math.max(to, glass[i] - step); map.triggerRepaint(); }
      }
      any = true; items.set([e, n, s.base + (s.beyond ? 4096 : 0), (s.ground ? -1 : 1) / stretch / s.k], i * 4);
    });
    if (!any) return; if (!kit) { gl = context; build(); }
    const near = px < 30, { starts } = made, far = [-args.projectionMatrix[10], args.projectionMatrix[14], args.nearZ * 1.02, haze], from = [...here, map.getPixelRatio()];
    const use = ({ p, u }) => { gl.useProgram(p); gl.uniformMatrix4fv(u.uM, false, m); gl.uniform4fv(u.uDepth, far); gl.uniform4fv(u.uEye, from); gl.uniform4f(u.uSee, px, d[15], up, mood); gl.uniform4fv(u.uItem, items); gl.uniform1fv(u.uGlass, glass); gl.uniform1f(u.uSteep, steep()); gl.uniform3fv(u.uAir, air(mood)); return u; };
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.STENCIL_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    use(kit.body); gl.bindVertexArray(kit.solid.vao); gl.drawElements(gl.TRIANGLES, starts[near ? full ? 3 : 2 : 1], gl.UNSIGNED_INT, 0);
    gl.depthMask(false); gl.drawElements(gl.TRIANGLES, starts[near && full ? 5 : 4] - starts[3], gl.UNSIGNED_INT, starts[3] * 4);
    if (mood > .02) {
      const u = use(kit.lamp); gl.bindVertexArray(kit.light.vao); gl.uniform1i(u.uWet, 0); gl.drawArrays(gl.POINTS, 0, made.lamps);
      if (full && zoom > 10) { gl.uniform1i(u.uWet, 1); gl.drawArrays(gl.POINTS, 0, made.wet); }
    }
    gl.depthMask(true); gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }
  /** Where the camera is: the one point that every line of sight passes through. */
  function eye() {
    const A = [d[0], d[4], d[8]], B = [d[1], d[5], d[9]], W = [d[3], d[7], d[11]], X = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], bw = X(B, W), wa = X(W, A), ab = X(A, B), det = A[0] * bw[0] + A[1] * bw[1] + A[2] * bw[2];
    return [0, 1, 2].map(i => -(d[12] * bw[i] + d[13] * wa[i] + d[15] * ab[i]) / det);
  }

  return {
    layer: {
      id: 'landmarks', type: 'custom', renderingMode: '3d', render,
      onAdd() { listen(false); listen(true); kit = null; dirty = true; },
      onRemove(_, context) { listen(false); if (kit && !context.isContextLost()) { for (const p of [kit.body, kit.lamp]) context.deleteProgram(p.p); for (const v of [kit.solid, kit.light]) { context.deleteVertexArray(v.vao); context.deleteBuffer(v.buffer); } context.deleteBuffer(kit.index); } kit = null; },
    },
    mood(x) { x = clamp(x, 0, 1); if (x !== mood && (Math.abs(x - mood) > .002 || x === 0 || x === 1)) { mood = x; map.triggerRepaint(); } },
    quality(q) { if (full !== !!q) { full = !!q; map.triggerRepaint(); } },
    deck(p) { const { rail } = made, s = sites[rail.site]; if (Math.abs(p[0] - s.p[0]) > .02 || Math.abs(p[1] - s.p[1]) > .02) return 0; const [off, at] = rail.near(p); return off < 25 && at > 1 && at < rail.len - 1 ? rail.z(at) * rise(map.getZoom()) : 0; },
  };
}

// --- shaders -----------------------------------------------------------------------------------------------------------------
// Metres from the middle of the view: x east, y north, z up. uSee: metres in a pixel, the view's depth at its middle, how much heights are stretched, night. uEye: where the camera is.
const HEAD = `#version 300 es
precision highp float; precision highp int;
uniform mat4 uM; uniform vec4 uDepth; uniform vec4 uSee; uniform vec4 uEye; uniform float uSteep; uniform vec4 uItem[${SITES}]; // uItem: a model's place east, north, its ground (4096 more: only seen past the end of the drawn ground), its scale (0: not drawn, less: not as steep as the terrain)
`;
const NEAR = `
// Draws as if a little nearer to the eye, so that a low deck does not flicker against the water. What lies past the last ground drawn is squeezed into the little depth that is left, in its order.
vec4 seen(vec3 p, float nearer) {
  vec4 c = uM * vec4(p, 1.); float end = uDepth.y / (1. - uDepth.x), w = max(c.w - nearer / uSee.x, uDepth.z); if (w > .97 * end) w = end * (.999 - .029 * exp((.97 - w / end) / 4.));
  if (c.w > uDepth.z) c.z = (uDepth.x * w + uDepth.y) / w * c.w; return c;
}
// How far past the end of the drawn ground: 0 before it, 1 behind it. Nothing ends where the ground fills the picture (uDepth.w 0).
float past(float w) { return uDepth.w * smoothstep(.70, .95, w * (1. - uDepth.x) / uDepth.y); }
// What stands there would hang in the sky. So it rises from the haze: nothing of its foot, nothing at the edge of the ground, all of it above the horizon, and nothing of what is very far.
float haze(vec3 p, float foot0) {
  float end = uDepth.y / (1. - uDepth.x), foot = uM[0][3] * uEye.x + uM[1][3] * uEye.y + uM[3][3], down = (1. - p.z / uEye.z) * (end - foot) / max(uM[0][3] * p.x + uM[1][3] * p.y + uM[3][3] - foot, 1.); // down: 1 at the edge of the ground, 0 at the horizon
  float far = distance(p.xy, uEye.xy); return (1. - smoothstep(12000., 16000., far)) * (1. - smoothstep(.05, .95, down)) * smoothstep(0., 45. + .003 * far, p.z - foot0);
}
// The farther away, the more of the sky's color it takes. Not by letting the sky through: walls and beams one behind the other would add up.
float pale(vec3 p) { return .9 - .85 * exp(-distance(p.xy, uEye.xy) / 13000.); }
float pixel(vec3 p) { return uSee.x * max(uM[0][3] * p.x + uM[1][3] * p.y + uM[2][3] * p.z + uM[3][3], 0.) / uSee.y; }
`;
const BODY_V = HEAD + NEAR + `
layout(location=0) in vec3 aAt; layout(location=1) in vec3 aOff; layout(location=2) in float aHalf; layout(location=3) in vec4 aColor; layout(location=4) in vec4 aNormal; layout(location=5) in vec4 aHow;
uniform float uGlass[${SITES}]; flat out float vGlass; flat out int vKind; out vec4 vColor; out vec4 vNormal; out vec3 vPlace; out float vThin; out float vNear; out float vAir;
void main() {
  vec4 item = uItem[int(aHow.x)]; if (item.w == 0.) { gl_Position = vec4(0., 0., 2., 1.); return; }
  float only = step(2000., item.z); item.z -= 4096. * only;
  vKind = int(aHow.y); vGlass = uGlass[int(aHow.x)]; vColor = aColor; vNormal = aNormal; vPlace = aAt + aOff;
  float rise = item.w < 0. ? uSee.z / uSteep : uSee.z; vec3 c = vec3(item.xy + aAt.xy * abs(item.w), item.z + aAt.z * rise); float px = pixel(c), least = aHow.z / 100. * (1. + .6 * smoothstep(20., 60., uSee.x)), s = max(1., (vKind == ${ROPE} ? .55 : least) * px / aHalf); // thin parts never get thinner than a set part of a pixel
  vThin = vKind == ${ROPE} ? min(1., 1.6 / s) * smoothstep(1.2, 4., least * 40. / px) : px;
  c += aOff * vec3(s, s, max(s, rise)); gl_Position = seen(c, px * 1.5); float gone = past(gl_Position.w); vNear = vKind == ${SHADE} || vKind == ${GLOW} ? 1. - gone : mix(1. - only, haze(c, item.z), gone); vAir = gone * pale(c);
  if (gone > 0. && vKind != ${ROPE} && dot(aNormal.xyz, uEye.xyz - vec3(item.xy, c.z)) < 0.) gl_Position = vec4(0., 0., 2., 1.); // or the far walls would show through the near ones
}`;
const BODY_F = HEAD + `
flat in float vGlass; flat in int vKind; in vec4 vColor; in vec4 vNormal; in vec3 vPlace; in float vThin; in float vNear; in float vAir; uniform vec3 uAir; out vec4 color;
float dice(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  float night = uSee.w; if (vNear <= .01 || vGlass > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))))) discard; // glass: only some of its points, evenly spread, so that what is behind it is drawn as if it were not there
  if (vKind == ${SHADE}) { float a = vNormal.z * vNormal.z * .30 * (1. - night) * vNear; color = vec4(vColor.rgb * a, a); return; }
  if (vKind == ${GLOW}) { color = vec4(vColor.rgb * vNormal.z * vNormal.z * .13 * night * vNear, 0.); return; }
  vec3 n = normalize(vNormal.xyz), base = vColor.rgb; float lit = vColor.a, sun = max(dot(n, vec3(-.52, .30, .80)), 0.), warm = vNormal.w;
  vec3 day = base * (vec3(.62, .65, .69) + .12 * n.z + vec3(.52, .49, .43) * sun + .10 * max(-n.y, 0.)), lamp = mix(vec3(1.02, 1.05, 1.1), vec3(1.25, .86, .50), warm), dark = base * vec3(.10, .135, .20) * (.7 + .5 * n.z);
  if (vKind == ${GLASS} || vKind == ${ROUND}) { // rows of windows: seen one by one close up, as an even tone from afar
    vec2 w = vec2((vKind == ${ROUND} ? atan(vPlace.y, vPlace.x) * 26. : dot(vPlace.xy, vec2(-n.y, n.x))) / 3.2, vPlace.z / 4.); float close = smoothstep(1.6, .5, vThin), pane = smoothstep(.10, .2, abs(fract(w.y) - .5)) * smoothstep(.06, .14, abs(fract(w.x) - .5));
    day *= mix(.90, mix(1.05, .74, pane), close); float on = step(.62, dice(floor(w + .5))); dark += lamp * mix(.16, .75 * on * pane, close); lit *= .22;
  }
  vec3 dusk = dark + mix(base, vec3(.62), .16) * lamp * lit * (1.12 - .42 * warm * smoothstep(70., 230., vPlace.z)) * (.55 + .25 * abs(n.x + n.y) - .25 * n.z); vec3 c = mix(day, dusk, night);
  c = mix(c, mix(vec3(1.), vec3(c.r), .3), smoothstep(20., 60., uSee.x) * .35 * (1. - night) * step(base.r - base.b, .25)); // from afar gray bridges are paler, to stand out from the water
  c = mix(c, uAir, vAir); float a = vKind == ${ROPE} ? vThin * .8 : 1.; a *= vNear * (1. - .4 * vGlass); color = vec4(c * a, a);
}`;
const LAMP_V = HEAD + NEAR + `
layout(location=0) in vec3 aAt; layout(location=1) in vec2 aSize; layout(location=2) in vec4 aColor; layout(location=3) in vec4 aHow; uniform int uWet; flat out vec4 vLight;
void main() {
  vec4 item = uItem[int(aHow.x)]; gl_Position = vec4(0., 0., 2., 1.); gl_PointSize = 1.; if (item.w == 0.) return;
  float rise = item.w < 0. ? uSee.z / uSteep : uSee.z; vec3 c = vec3(item.xy + aAt.xy * abs(item.w), item.z + aAt.z * rise); float power = 1.;
  float gone = past(uM[0][3] * c.x + uM[1][3] * c.y + uM[2][3] * c.z + uM[3][3]);
  if (uWet == 1) { c.z = -c.z; vec3 way = c - uEye.xyz; c = uEye.xyz + way * (uEye.z / (uEye.z - c.z)); c.z = 1.; power = .5 * (1. - .8 * abs(normalize(way).z)); } // the spot on the water where the eye sees the lamp's mirror image
  float px = pixel(c), size = max(aSize.x / px, 3.4), crowd = min(1., aSize.y / px / 5.); // from afar a row of lamps melts into a line of even brightness
  gl_PointSize = min(size * (uWet == 1 ? 3.4 : 1.), 60.) * uEye.w; vLight = vec4(aColor.rgb, power * mix(crowd, 1., .12) * mix(.8, 1., smoothstep(3.4, 8., size)) * uSee.w); gl_Position = seen(c, px * 3. + 4.); vLight.a *= uWet == 1 ? 1. - gone : mix(1., haze(c, item.z) * (1. - pale(c)), gone);
}`;
const LAMP_F = HEAD + `
flat in vec4 vLight; uniform int uWet; out vec4 color;
void main() { vec2 p = gl_PointCoord * 2. - 1.; if (uWet == 1) p.x *= 4.5; float r = length(p), a = max(0., 1. - r); color = vec4(vLight.rgb * (a * a * a + smoothstep(.42, .16, r) * (uWet == 1 ? .15 : .75)) * vLight.a, 0.); }`;
