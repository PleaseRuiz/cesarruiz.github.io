// The rolling stock: a small model-railway set of our own, told apart by shape. Everything is built here from a few numbers, in metres:
// x runs forward, y to the left, z up. A point is [e, x, y, z]: e pins it to the back (-.5), middle (0) or front (.5) of the car and x is the
// distance from there, so a car can be stretched without stretching its nose.
export const MATERIAL = { BODY: 0, SIDE: 1, ROOF: 2, GLASS: 3, DARK: 4, LINE: 5, LAMP: 6 };
const { BODY, SIDE, ROOF, GLASS, DARK, LINE, LAMP } = MATERIAL;

// What is painted on the sides, one row per style. band, win, win2: from and to, in metres above the rails. pitch, fill: one window every so many metres,
// and how much of that is glass. door: spacing (0 for none), place of one of them, half its width. stripe: half the width of the roof stripe.
// low: height up to which the side is in the line's color. size: width and height the numbers are measured on.
const PAINT = [
  { name: 'block', size: [1, 1], band: [0, 0], win: [0, 0], pitch: 1, fill: 0, stripe: .3 },
  { name: 'metro', size: [3.2, 3.2], band: [.95, 1.3], win: [1.55, 2.4], pitch: 1.78, fill: .8, door: [7.1, 0, .72], stripe: .8 },
  { name: 'emu', size: [3, 4.9], band: [2.15, 2.6], win: [1.15, 1.95], win2: [2.95, 3.85], pitch: 1.6, fill: .78, door: [12.4, 6.2, .8], stripe: .72 },
  { name: 'dmu', size: [3.2, 4.4], band: [1.0, 1.65], win: [2.05, 3.0], pitch: 2.1, fill: .86, door: [12.6, 6.3, .75], stripe: .8 },
  { name: 'engine', size: [3.1, 4.9], band: [3.05, 3.4], win: [1.75, 2.6], pitch: 1.5, fill: .34, stripe: .6, low: 9 },
  { name: 'coach', size: [3.1, 4.9], band: [1.15, 1.7], win: [2.15, 3.15], pitch: 2.55, fill: .74, door: [23, 11.5, .45], stripe: .7 },
  { name: 'tram', size: [2.7, 3.6], band: [.45, .8], win: [1.15, 2.45], pitch: 2.3, fill: .93, door: [5.2, 1.2, .7], stripe: .62 },
  { name: 'pcc', size: [2.7, 3.3], band: [0, 0], win: [1.65, 2.35], pitch: .92, fill: .7, stripe: .55, low: 1.35 },
  { name: 'cable', size: [2.4, 3.2], band: [0, 0], win: [1.35, 2.15], pitch: .78, fill: .72, stripe: .5, low: 1.1 },
  { name: 'pod', size: [2.7, 3.3], band: [.5, .8], win: [1.05, 2.45], pitch: 5, fill: .97, door: [5, 0, .8], stripe: .62 },
  { name: 'deck', size: [11, 9], band: [0, 0], win: [3.3, 4.25], win2: [5.9, 6.85], pitch: 1.7, fill: .8, stripe: 2.6 },
  { name: 'hull', size: [11, 9], band: [1.45, 2.05], win: [0, 0], pitch: 1, fill: 0, stripe: 9 },
];
const paint = name => PAINT.findIndex(p => p.name === name);

/** A model under construction. L is its length; colors name the paint of its sides and roof. */
function kit(L, colors) {
  const [W, H] = PAINT[paint(colors)].size, out = [], at = ([e, x, y, z]) => [e * L + x, y, z];
  const tri = (a, b, c, mat, style) => {
    const [p, q, r] = [at(a), at(b), at(c)], u = q.map((v, i) => v - p[i]), v = r.map((w, i) => w - p[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], h = Math.hypot(...n); if (h < 1e-6) return;
    for (const s of [a, b, c]) out.push(s[0], s[1], s[2] / W, s[3] / H, n[0] / h, n[1] / h, n[2] / h, paint(style || colors) * 8 + mat);
  };
  const quad = (a, b, c, d, mat, style) => { tri(a, b, c, mat, style); tri(a, c, d, mat, style); };
  return {
    out, quad,
    /** A body drawn through cross-sections. ring: half of one, [y, z] from the bottom edge up to the middle. Each station: { e, x, w: width, top, low: heights to squeeze it into }. */
    loft(stations, ring, mats, caps = [BODY, BODY], style) {
      const full = [...ring, ...ring.map(([y, z]) => [-y, z]).reverse()], n = ring.length, max = ring[n - 1][1], min = ring[0][1];
      const rows = stations.map(({ e, x = 0, w = 1, top = max, low = min }) => full.map(([y, z]) => [e, x, y * w, low + (z - min) * (top - low) / (max - min)]));
      const side = j => Math.min(j, full.length - 2 - j);
      for (let i = 1; i < rows.length; i++) for (let j = 0; j < full.length - 1; j++) quad(rows[i - 1][j], rows[i - 1][j + 1], rows[i][j + 1], rows[i][j], mats(side(j), i - 1), style);
      const front = rows[rows.length - 1], back = rows[0];
      for (let j = 1; j < full.length - 1; j++) { tri(front[0], front[j], front[j + 1], caps[1], style); tri(back[0], back[j + 1], back[j], caps[0], style); }
    },
    box(e0, x0, e1, x1, y0, y1, z0, z1, mat, top = mat, style) {
      const p = (f, y, z) => f ? [e1, x1, y, z] : [e0, x0, y, z];
      quad(p(0, y1, z0), p(0, y1, z1), p(1, y1, z1), p(1, y1, z0), mat, style); quad(p(1, y0, z0), p(1, y0, z1), p(0, y0, z1), p(0, y0, z0), mat, style);
      quad(p(1, y1, z0), p(1, y1, z1), p(1, y0, z1), p(1, y0, z0), mat, style); quad(p(0, y0, z0), p(0, y0, z1), p(0, y1, z1), p(0, y1, z0), mat, style);
      quad(p(0, y1, z1), p(0, y0, z1), p(1, y0, z1), p(1, y1, z1), top, style);
    },
    /** Two lamps on a front, or one in the middle. x: how far back from the very front. */
    lamps(x, y, z, r = .16) { for (const s of y ? [y, -y] : [0]) quad([.5, x, s + r, z - r], [.5, x, s + r, z + r], [.5, x, s - r, z + r], [.5, x, s - r, z - r], LAMP); },
  };
}

// The usual body: skirt, side, shoulder, roof. mats by place in the ring.
const shell = (W, low, sill, eave, H, roof = .55) => [[W * .42, low], [W / 2, sill], [W / 2, eave], [W * .39, eave + (H - eave) * .72], [W / 2 * roof * .5, H]];
const usual = j => [DARK, SIDE, BODY, ROOF, ROOF][j];

const MODELS = {
  // From afar every vehicle is this: a plain block in the line's color, rounded at the front by the shader.
  far: [1, 'block', m => {
    const stops = [-.5, -.25, 0, .25, .5];
    m.loft(stops.map(e => ({ e })), [[.5, 0], [.5, .62], [.3, 1]], j => j ? ROOF : BODY);
  }],
  metroEnd: [21.3, 'metro', m => {
    m.loft([{ e: -.5 }, { e: .5, x: -2.7 }, { e: .5, x: -1.3, w: .97, top: 2.8 }, { e: .5, x: -.4, w: .89, top: 2 }, { e: .5, w: .78, top: 1.35, low: .5 }], shell(3.2, .3, .8, 2.55, 3.2),
      (j, i) => !i ? usual(j) : j === 0 ? DARK : i < 3 ? j === 1 ? BODY : GLASS : LINE, [DARK, LINE]);
    m.lamps(.03, .75, .98, .14); m.box(-.5, 3.5, -.5, 7.5, -.7, .7, 3.1, 3.42, DARK, ROOF);
  }],
  metroMid: [21.3, 'metro', m => { m.loft([{ e: -.5 }, { e: .5 }], shell(3.2, .3, .8, 2.55, 3.2), usual, [DARK, DARK]); m.box(0, -2, 0, 2, -.7, .7, 3.1, 3.42, DARK, ROOF); }],
  emuEnd: [25, 'emu', m => {
    m.loft([{ e: -.5 }, { e: .5, x: -3.3 }, { e: .5, x: -.6, w: .92, top: 2.5 }, { e: .5, w: .82, top: 1.95, low: .55 }], shell(3, .3, .7, 4.15, 4.9),
      (j, i) => !i ? usual(j) : j === 0 ? DARK : i === 1 ? j === 1 ? BODY : GLASS : LINE, [DARK, LINE]);
    m.lamps(.03, .8, 1.35, .18); m.box(-.5, 2, -.5, 6, -.75, .75, 4.75, 5.15, DARK, ROOF);
  }],
  emuMid: [25, 'emu', m => {
    m.loft([{ e: -.5 }, { e: .5 }], shell(3, .3, .7, 4.15, 4.9), usual, [DARK, DARK]);
    m.box(-.5, 3, -.5, 5.6, -.8, .8, 4.78, 5.1, DARK); m.box(-.5, 3.4, -.5, 3.7, -.9, .9, 5.1, 5.75, DARK); m.box(.5, -7, .5, -3, -.75, .75, 4.75, 5.1, DARK, ROOF);
  }],
  dmuEnd: [25.9, 'dmu', m => {
    m.loft([{ e: -.5 }, { e: .5, x: -1.5 }, { e: .5, x: -.25, w: .92, top: 2.6 }, { e: .5, w: .9, top: 2.1, low: .5 }], shell(3.2, .3, .85, 3.5, 4.4, .7),
      (j, i) => !i ? usual(j) : j === 0 ? DARK : i === 1 && j > 1 ? GLASS : i === 1 ? DARK : LINE, [DARK, LINE]);
    m.lamps(.03, 1, 1.35, .2); m.box(.5, -8.6, .5, -4.4, -1, 1, 4.2, 4.95, DARK, ROOF); m.box(-.5, 2.4, -.5, 8.4, -1, 1, 4.2, 4.95, DARK, ROOF);
  }],
  engine: [25.9, 'engine', m => { // a low snout, then the cab
    const roof = shell(3.1, .35, 1.15, 4.0, 4.65, .8);
    m.loft([{ e: -.5, x: .3 }, { e: .5, x: -4.6 }, { e: .5, x: -3, w: .96, top: 2.75 }, { e: .5, x: -.7, w: .84, top: 2.45 }, { e: .5, w: .62, top: 1.9, low: .45 }], roof,
      (j, i) => j === 0 ? DARK : !i ? usual(j) : i === 1 && j > 1 ? GLASS : LINE, [DARK, LINE]);
    m.lamps(-.62, .45, 2.05, .2); m.box(-.5, 1.6, -.5, 6.2, -1.15, 1.15, 4.45, 5, DARK); m.box(-.5, 8, -.5, 12, -.9, .9, 4.45, 4.9, DARK); m.box(.5, -9, .5, -6.6, -.8, .8, 4.5, 4.95, DARK, LINE);
  }],
  coach: [25.9, 'coach', m => { m.loft([{ e: -.5 }, { e: .5 }], shell(3.1, .4, 1, 3.75, 4.55, .9), usual, [DARK, DARK]); m.lamps(.03, 1.1, 1.5, .14); m.box(-.5, -.45, -.5, 0, -.6, .6, .9, 3.3, DARK); }],
  tramEnd: [11.4, 'tram', m => {
    m.loft([{ e: -.5, x: .55 }, { e: .5, x: -2.1 }, { e: .5, x: -.65, w: .88, top: 2.1 }, { e: .5, w: .68, top: 1.05, low: .35 }], shell(2.7, .2, .4, 2.7, 3.2, .8),
      (j, i) => !i ? usual(j) : j === 0 ? DARK : i === 1 ? GLASS : j === 1 ? LINE : GLASS, [DARK, LINE]);
    m.lamps(-.12, .72, .78, .15); m.box(-.5, -.3, -.5, .55, -1.12, 1.12, .4, 2.95, DARK); m.box(-.5, 1.5, -.5, 5.6, -.85, .85, 3.1, 3.6, DARK, ROOF);
  }],
  tramMid: [9.1, 'tram', m => {
    m.loft([{ e: -.5, x: .55 }, { e: .5, x: -.3 }], shell(2.7, .2, .4, 2.7, 3.2, .8), usual, [DARK, DARK]); m.box(-.5, -.3, -.5, .55, -1.12, 1.12, .4, 2.95, DARK);
    m.box(0, -1.4, 0, 1.4, -.8, .8, 3.1, 3.35, DARK); m.box(0, -.15, 0, .15, -.85, .85, 3.35, 4.2, DARK);
  }],
  pcc: [14.5, 'pcc', m => { // round at both ends, seen from above
    const bow = [[0, .42], [.35, .72], [.95, .9], [1.8, 1]], tops = [2.9, 3.05, 3.2, 3.3], ends = bow.map(([x, w], i) => ({ x, w, top: tops[i] }));
    m.loft([...ends.map(s => ({ ...s, e: -.5 })), ...ends.reverse().map(s => ({ ...s, e: .5, x: -s.x }))], [[1.1, .25], [1.35, .55], [1.35, 2.5], [1.05, 2.95], [.45, 3.3]],
      (j, i) => j === 0 ? DARK : j === 1 ? SIDE : j === 2 ? BODY : ROOF, [SIDE, SIDE]);
    m.lamps(.04, 0, 1.45, .2); m.box(0, -2, 0, 1.2, -.4, .4, 3.2, 3.5, DARK); m.quad([0, -1.5, .06, 3.5], [-.5, .4, .06, 4.9], [-.5, .4, -.06, 4.9], [0, -1.5, -.06, 3.5], DARK);
  }],
  cable: [8.4, 'cable', m => { // a closed cabin between two open ends with benches, one long roof with a raised middle
    m.box(-.5, .15, .5, -.15, -1.1, 1.1, .35, .62, DARK, LINE); m.box(0, -1.7, 0, 1.7, -1.12, 1.12, .5, 2.5, SIDE, BODY);
    for (const s of [-.5, .5]) {
      const f = Math.sign(s); m.box(s, f > 0 ? -2.3 : .5, s, f > 0 ? -.5 : 2.3, -.45, .45, .6, 1.2, LINE);
      for (const y of [-1.08, .96]) m.box(s, f > 0 ? -.45 : .33, s, f > 0 ? -.33 : .45, y, y + .12, .6, 2.55, LINE);
      m.box(s, f > 0 ? -.3 : .1, s, f > 0 ? -.1 : .3, -.95, .95, .55, 1.35, LINE);
    }
    m.loft([{ e: -.5, w: .8, top: 2.62 }, { e: -.5, x: .5 }, { e: .5, x: -.5 }, { e: .5, w: .8, top: 2.62 }], [[1.2, 2.48], [1.15, 2.6], [.6, 2.8]], j => j ? BODY : LINE, [LINE, LINE]);
    m.box(-.5, .9, .5, -.9, -.62, .62, 2.72, 3.1, GLASS, ROOF); m.lamps(-.06, 0, 1.15, .17);
  }],
  pod: [11, 'pod', m => {
    m.loft([{ e: -.5, w: .8, top: 3.1 }, { e: -.5, x: .45 }, { e: .5, x: -.45 }, { e: .5, w: .8, top: 3.1 }], shell(2.7, .3, .5, 2.75, 3.3, .85), (j, i) => j === 0 ? DARK : i === 1 ? usual(j) : j === 1 ? GLASS : BODY, [GLASS, GLASS]);
    m.lamps(.03, .75, .75, .14);
  }],
  ferry: [41, 'deck', m => {
    for (const y of [3.9, -3.9]) { // two hulls, sharp at the bow
      const at = (e, x, w, top, low) => [[e, x, y + w, low], [e, x, y + w * 1.12, top], [e, x, y - w * 1.12, top], [e, x, y - w, low]], s = [at(-.5, 0, 1.35, 2.5, 0), at(.5, -11, 1.35, 2.5, 0), at(.5, -4, .75, 2.75, .1), at(.5, 0, .05, 3.1, .7)];
      for (let i = 1; i < 4; i++) for (let j = 0; j < 3; j++) m.quad(s[i - 1][j], s[i - 1][j + 1], s[i][j + 1], s[i][j], j === 1 ? BODY : SIDE, 'hull');
      m.quad(s[0][3], s[0][2], s[0][1], s[0][0], LINE);
    }
    const cabin = (e, x, f, back, w, z0, z1, slope) => { // a deckhouse with a raked, glazed front
      const a = [[-.5, back, w, z0], [-.5, back, w, z1], [-.5, back, -w, z1], [-.5, back, -w, z0]], c = [[e, x, w * f, z0], [e, x - slope, w * f, z1], [e, x - slope, -w * f, z1], [e, x, -w * f, z0]];
      m.quad(a[0], a[1], c[1], c[0], SIDE); m.quad(c[3], c[2], a[2], a[3], SIDE); m.quad(c[0], c[1], c[2], c[3], GLASS); m.quad(a[3], a[2], a[1], a[0], GLASS); m.quad(a[1], a[2], c[2], c[1], z1 > 7 && z1 < 8 ? ROOF : BODY);
    };
    m.box(-.5, .4, .5, -8, -5.3, 5.3, 2.3, 2.75, LINE, BODY); cabin(.5, -8.5, .8, 2.5, 5, 2.75, 5, 1.6); m.box(-.5, 1.5, .5, -13, -5.2, 5.2, 5, 5.25, LINE, BODY);
    cabin(.5, -14, .85, 7, 4.3, 5.25, 7.2, 1.4); cabin(.5, -15.5, .8, 19, 2.3, 7.2, 9, .8);
    m.box(-.5, 9.5, -.5, 12, 2, 3.2, 7.2, 9, LINE); m.box(-.5, 9.5, -.5, 12, -3.2, -2, 7.2, 9, LINE); m.box(-.5, 18, -.5, 18.4, -.2, .2, 7.2, 11.5, DARK); m.lamps(-9.3, 1.6, 5.1, .35);
  }],
};

// Which model stands at the front, in the middle and at the back of each kind of train.
const TRAINS = {
  metro: ['metroEnd', 'metroMid', 'metroEnd'], emu: ['emuEnd', 'emuMid', 'emuEnd'], dmu: ['dmuEnd', 'dmuEnd', 'dmuEnd'], loco: ['engine', 'coach', 'coach'],
  tram: ['tramEnd', 'tramMid', 'tramEnd'], pcc: ['pcc', 'pcc', 'pcc'], cable: ['cable', 'cable', 'cable'], ferry: ['ferry', 'ferry', 'ferry'], pod: ['pod', 'pod', 'pod'],
};

/**
 * The whole set, ready for the graphics card. points: eight numbers a corner (e, x, y / width, z / height, normal, paint x 8 + material).
 * far: [first corner, how many]. trains[style]: the same for front, middle and back. paint: sixteen numbers a style.
 */
export function rollingStock() {
  const points = [], place = {};
  for (const [name, [L, colors, build]] of Object.entries(MODELS)) {
    const m = kit(L, colors), first = points.length / 8; build(m); for (const v of m.out) points.push(v);
    place[name] = [first, m.out.length / 8];
  }
  const rows = PAINT.flatMap(({ size, band, win, win2 = [0, 0], pitch, fill, door = [0, 0, 0], stripe, low = 0 }) => [...band, ...win, ...win2, pitch, fill, ...door, stripe, low, ...size, 0]);
  return { points: new Float32Array(points), far: place.far, paint: new Float32Array(rows), kinds: PAINT.length, trains: Object.fromEntries(Object.entries(TRAINS).map(([k, v]) => [k, v.map(n => place[n])])) };
}
