// Lines that share a corridor, drawn side by side. Works out, for every point of every line, how far to one side it is drawn,
// and gives the same answer for the trains, so that a train always rides on its own line.
import { SYSTEMS, ORDER, line } from './look.js';
import { at, measure, nearest, RAD, M } from './geo.js';

/** Pixels between two lines side by side, by zoom. */
export const GAP = [[7, 1.8], [10, 3.2], [13, 6], [16, 10]];
export function gapAt(zoom) {
  if (zoom <= GAP[0][0]) return GAP[0][1];
  for (let i = 1; i < GAP.length; i++) if (zoom <= GAP[i][0]) { const [z, g] = GAP[i - 1], [y, h] = GAP[i]; return g + (zoom - z) / (y - z) * (h - g); }
  return GAP[GAP.length - 1][1];
}

// Which systems share corridors with one another, and what counts as sharing, in metres. Tracks go together when they come within `near`, for as long
// as they stay within `far`; gaps shorter than `bridge` are closed and stretches shorter than `least` ignored. A change of place takes `taper`.
// slim: light rail is drawn thinner, and closer together, than the railroads. stray: how far from its longest version another version of a line has to
// run before that stretch is drawn too.
const GROUPS = [
  { keys: ['bart', 'caltrain', 'smart', 'amtrak'], step: 100, near: 150, far: 300, bridge: 500, least: 500, taper: 600, stray: 60 },
  { keys: ['muni'], slim: .6, step: 25, near: 35, far: 60, bridge: 300, least: 350, taper: 220, stray: 40 },
  { keys: ['vta'], slim: .6, step: 50, near: 35, far: 60, bridge: 500, least: 500, taper: 300, stray: 40 },
  { keys: ['ferry'], stray: 200 },
];
const APART = 40; // metres: tracks further apart than this really are side by side, so they keep the order they have on the ground

/** Where lines share a corridor, give each its own place side by side. A piece with a `branch` number belongs to one of its line's branches. */
export function bundles(systems) {
  const parts = [];
  for (const g of GROUPS) parts.push(solve(g, g.keys.map(k => systems.find(s => s.key === k)).filter(Boolean), g.slim && parts[0]));
  const rank = SYSTEMS.map(s => s.key), lines = parts.flatMap(p => p.lines).filter(l => !l.main).sort((a, b) => rank.indexOf(a.sys.key) - rank.indexOf(b.sys.key));
  const kept = new WeakMap(); // pattern -> its places
  return {
    lines: lines.map(({ sys, id, color, name, kind, track, all }) => ({ sys, id, color, name, kind, track, tracks: all.map(l => l.track), pieces: all.flatMap((l, i) => i ? l.pieces.map(p => ({ ...p, branch: i })) : l.pieces) })),
    side(run, d) {
      let p = kept.get(run.pat);
      if (!p) { const l = line(run.sys, run.pat.route).id, own = lines.find(x => x.sys === run.sys && x.id === l); if (own && !own.kept.has(run.track)) own.kept.set(run.track, along(own, run.track)); kept.set(run.pat, p = own ? own.kept.get(run.track) : ALONE); }
      return value(p, d);
    },
  };
}

// --- a profile: places x along a track and the side y at each, straight in between ---------------------------------------
const ALONE = { x: [0], y: [0] };
function value({ x, y }, d) {
  let lo = 0, hi = x.length - 1;
  if (d <= x[0]) return y[0]; if (d >= x[hi]) return y[hi];
  while (hi - lo > 1) { const m = lo + hi >> 1; x[m] <= d ? lo = m : hi = m; }
  return y[lo] + (y[hi] - y[lo]) * (d - x[lo]) / (x[hi] - x[lo] || 1);
}
/** Leave out the points a straight line between their neighbors would give anyway. */
function thin(x, y) {
  const X = [x[0]], Y = [y[0]]; let from = 0;
  for (let i = 2; i < x.length; i++) {
    let straight = x[i] > x[from];
    for (let j = from + 1; straight && j < i; j++) straight = Math.abs(y[from] + (y[i] - y[from]) * (x[j] - x[from]) / (x[i] - x[from]) - y[j]) < .004;
    if (!straight || i - from > 60) { from = i - 1; X.push(x[from]); Y.push(y[from]); }
  }
  if (x.length > 1) { X.push(x[x.length - 1]); Y.push(y[y.length - 1]); }
  return { x: Float64Array.from(X), y: Float32Array.from(Y) };
}

// --- the drawn lines -----------------------------------------------------------------------------------------------------
/**
 * One entry per line of a system: its longest version. Lines that ORDER leaves out come first, so the everyday ones are drawn over them.
 * all: that entry and one more for every branch, each with `main` pointing back at it.
 */
function drawn(sys, stray) {
  const by = new Map(), order = ORDER[sys.key];
  for (const pat of sys.patterns) {
    const l = line(sys, pat.route), track = sys.tracks[pat.shape], had = by.get(l.id) || by.set(l.id, { ...l, sys, track, tracks: new Set(), order: order ? order.indexOf(l.id) : pat.route }).get(l.id);
    had.tracks.add(track); if (track.len > had.track.len) had.track = track;
  }
  const lines = [...by.values()].sort((a, b) => a.order - b.order);
  for (const l of lines) l.all = [l, ...branches(l, stray).map(track => ({ ...l, track, main: l }))];
  return lines.flatMap(l => l.all);
}

/** The stretches of a line's other versions that lie away from its longest one: a true branch, or the other street of a one-way pair. As tracks of their own. */
function branches({ track, tracks }, stray) {
  const step = Math.min(50, stray), limit = stray ** 2 + (step / 2) ** 2, grid = new Map(), out = [], key = (x, y) => Math.floor(x / stray) * 1e5 + Math.floor(y / stray);
  const add = s => { for (let i = 0; i < s.n; i++) { const k = key(s.x[i], s.y[i]), c = grid.get(k); c ? c.push(s.x[i], s.y[i]) : grid.set(k, [s.x[i], s.y[i]]); } };
  const off = (x, y) => { let best = Infinity; for (let p = -1; p < 2; p++) for (let q = -1; q < 2; q++) { const c = grid.get(key(x + p * stray, y + q * stray)); if (c) for (let i = 0; i < c.length; i += 2) { const h = (c[i] - x) ** 2 + (c[i + 1] - y) ** 2; if (h < best) best = h; } } return best; };
  add(sample(track, 0, track.len, step));
  for (const t of [...tracks].filter(t => t !== track).sort((a, b) => b.len - a.len)) {
    const s = sample(t, 0, t.len, step), away = Float64Array.from(s.d, (_, i) => off(s.x[i], s.y[i])), found = [];
    for (let i = 0; i < s.n; i++) if (away[i] > limit) {
      let a = i, b = i; while (b < s.n - 1 && away[b + 1] > limit) b++;
      i = b; if (s.d[b] - s.d[a] < (stray === 60 ? 100 : 250)) continue;
      while (a && away[a] > step ** 2 / 2 && away[a - 1] <= away[a]) a--; while (b < s.n - 1 && away[b] > step ** 2 / 2 && away[b + 1] <= away[b]) b++; // from where it leaves to where it is back
      const cut = slice(t, s.d[a], s.d[b]), touch = d => at(track, nearest(track, at(t, d).p)[1]).p; // on the railroads it begins and ends on the main line itself, a little way before and after
      if (stray === 60) { if (a) cut.unshift(touch(Math.max(0, s.d[a] - 120))); if (b < s.n - 1) cut.push(touch(Math.min(t.len, s.d[b] + 120))); }
      found.push(measure(cut));
    }
    for (const f of found) { out.push(f); add(sample(f, 0, f.len, step)); }
  }
  return out;
}

/** Where a track turns back on itself, as BART does at the airport: the distances that divide it into legs. */
function turns(track) {
  const { cum, len } = track, cuts = [0], REACH = 60;
  for (let i = 1; i < cum.length - 1; i++) { // the way in and the way out, seen from a little distance: nearly opposite only at a true reversal
    const c = track.line[i], k = Math.cos(c[1] * RAD), a = at(track, cum[i] - REACH).p, b = at(track, cum[i] + REACH).p;
    const ax = (c[0] - a[0]) * k, ay = c[1] - a[1], bx = (b[0] - c[0]) * k, by = b[1] - c[1], turn = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
    if (turn < -.8 && cum[i] > REACH && cum[i] < len - REACH && cum[i] - cuts[cuts.length - 1] > REACH) cuts.push(cum[i]);
  }
  return [...cuts, len];
}

/** Points every `step` metres of a stretch of track, on a flat plan in metres, with the direction of travel. */
function sample(track, from, to, step) {
  const n = Math.max(1, Math.round((to - from) / step)), s = { n: n + 1, d: new Float64Array(n + 1), x: new Float64Array(n + 1), y: new Float64Array(n + 1), e: new Float64Array(n + 1), v: new Float64Array(n + 1) };
  const { line: pts, cum } = track, k = Math.cos(37.7 * RAD) * M; let j = 0;
  while (j < cum.length - 2 && cum[j + 1] <= from) j++;
  for (let i = 0; i <= n; i++) {
    const d = from + (to - from) * i / n;
    while (j < cum.length - 2 && cum[j + 1] < d) j++;
    const a = pts[j], b = pts[j + 1], t = (d - cum[j]) / (cum[j + 1] - cum[j] || 1), e = (b[0] - a[0]) * k, v = (b[1] - a[1]) * M, h = Math.hypot(e, v) || 1;
    s.d[i] = d; s.x[i] = a[0] * k + t * e; s.y[i] = a[1] * M + t * v; s.e[i] = e / h; s.v[i] = v / h;
  }
  return s;
}

// --- one group of systems ------------------------------------------------------------------------------------------------
const solved = []; // the latest answer for each group, so that adding a system later does not work out the others again
function solve(group, systems, rail) {
  const g = GROUPS.indexOf(group), had = solved[g];
  if (had && had.rail === rail && had.systems.length === systems.length && systems.every((s, i) => s === had.systems[i])) return had;
  const lines = systems.flatMap(s => drawn(s, group.stray)), legs = [];
  for (const l of lines) {
    l.group = group; l.legs = []; l.kept = new Map(); // track -> its places
    if (!group.step) { l.places = ALONE; l.pieces = [{ coords: l.track.line, side: 0 }]; continue; }
    const cuts = turns(l.track);
    for (let i = 1; i < cuts.length; i++) l.legs.push(legs[legs.length] = { l, i: legs.length, from: cuts[i - 1], to: cuts[i], runs: [], cuts: [], s: sample(l.track, cuts[i - 1], cuts[i], group.step) });
  }
  if (group.step) { place(group, legs, overlaps(group, legs)); if (rail && legs.length) aside(group.slim, legs, rail.lines.flatMap(l => l.legs)); for (const l of lines) if (l.main) join(l); for (const l of lines) draw(l); }
  return solved[g] = { systems, lines, rail };
}

/** A branch begins and ends where its line is drawn, and only then moves to its own place. */
function join(l) {
  const first = l.legs[0], last = l.legs[l.legs.length - 1];
  for (const [g, end, d] of [[first, 0, first.from], [last, 1, last.to]]) {
    const here = at(l.track, d), [off, m] = nearest(l.main.track, here.p); if (off > 45) continue;
    const there = at(l.main.track, m), leg = l.main.legs.find(x => m <= x.to) || l.main.legs[l.main.legs.length - 1], s = leg.steps.find(x => m <= x.to) || leg.steps[leg.steps.length - 1], side = s.side * Math.sign(there.e * here.e + there.n * here.n);
    const own = g.steps[end ? g.steps.length - 1 : 0], cut = Math.min(20, (own.to - own.from) / 3); if (own.side === side) continue;
    end ? g.steps.push({ ...own, from: own.to -= cut, to: d, side, wide: 1e3 }) : g.steps.unshift({ ...own, to: own.from += cut, from: d, side, wide: 1e3 });
  }
}

/** Every stretch where two legs run together: { a, b, A, B, way, right }, A and B being matching distances along each. own: only look for the first `own` legs beside the rest. */
function overlaps({ step, near, far, bridge, least }, legs, own = 0) {
  // Every sample of every leg in one set of arrays, and a grid of squares to find the ones nearby.
  const total = legs.reduce((t, g) => t + g.s.n, 0), [x, y, e, v, d] = Array.from({ length: 5 }, () => new Float64Array(total)), leg = new Int32Array(total), grid = new Map(), runs = [];
  const col = t => Math.floor(x[t] / far), row = t => Math.floor(y[t] / far), limit = (far + step) ** 2; let t = 0;
  for (const g of legs) {
    x.set(g.s.x, t); y.set(g.s.y, t); e.set(g.s.e, t); v.set(g.s.v, t); d.set(g.s.d, t); g.first = t;
    for (const end = t + g.s.n; t < end; t++) { leg[t] = g.i; const k = col(t) * 1e5 + row(t), c = grid.get(k); c ? c.push(t) : grid.set(k, [t]); }
  }
  const best = new Float64Array(legs.length), who = new Int32Array(legs.length);
  for (const a of own ? legs.slice(0, own) : legs) {
    const hits = new Map(); let c = NaN, r = NaN, by = [];
    for (let i = a.first; i < a.first + a.s.n; i++) {
      if (col(i) !== c || row(i) !== r) {
        c = col(i); r = row(i); by = [];
        for (let p = -1; p < 2; p++) for (let q = -1; q < 2; q++) for (const m of grid.get((c + p) * 1e5 + r + q) || []) if (leg[m] > a.i && leg[m] >= own) by.push(m);
      }
      const seen = [];
      for (const m of by) {
        const h = (x[m] - x[i]) ** 2 + (y[m] - y[i]) ** 2; if (h > limit || Math.abs(e[m] * e[i] + v[m] * v[i]) < .75) continue;
        const b = leg[m]; if (!seen.includes(b)) { seen.push(b); best[b] = h; who[b] = m; } else if (h < best[b]) { best[b] = h; who[b] = m; }
      }
      for (const b of seen) {
        const m = who[b], dx = x[i] - x[m], dy = y[i] - y[m], ahead = dx * e[m] + dy * v[m]; if (Math.abs(ahead) > step * .75) continue; // past the other's end
        const right = dy * e[i] - dx * v[i]; if (Math.abs(right) > far) continue; // metres from this leg to the other, to the right of travel
        hits.has(b) || hits.set(b, []);
        hits.get(b).push({ d: d[i], db: Math.max(legs[b].from, Math.min(legs[b].to, d[m] + ahead)), right, way: e[m] * e[i] + v[m] * v[i] > 0 ? 1 : -1 });
      }
    }
    for (const [b, all] of hits) {
      let from = 0;
      for (let i = 1; i <= all.length; i++) {
        const p = all[i - 1], h = all[i];
        if (h && h.way === p.way && h.d - p.d < bridge && Math.abs((h.db - p.db) * p.way - (h.d - p.d)) < bridge) continue;
        for (const part of crossed(all.slice(from, i))) keep(a, legs[b], part);
        from = i;
      }
    }
  }
  return runs;

  function keep(a, b, h) {
    const mean = h.reduce((t, q) => t + q.right, 0) / h.length, long = h[h.length - 1].d - h[0].d;
    if (long < (Math.abs(mean) > APART ? 2 * least : least) || !h.some(q => Math.abs(q.right) < near)) return;
    const run = { a, b, way: h[0].way, A: h.map(q => q.d), B: h.map(q => q.db), right: Math.abs(mean) > APART ? 1e6 * Math.sign(mean) : 0 };
    if (!run.right) run.right = parting(run, 0) + parting(run, 1);
    runs.push(run); a.runs.push(run); b.runs.push(run);
  }
}

/** Two tracks well apart that change sides on the ground change sides on the map there too. */
function crossed(h) {
  const out = []; let from = 0, was = 0, last = 0;
  for (let i = 0; i < h.length; i++) {
    const now = Math.abs(h[i].right) > APART * 1.5 ? Math.sign(h[i].right) : 0;
    if (now && was && now !== was) { let c = last; while (c < i && Math.sign(h[c].right) === was) c++; out.push(h.slice(from, c)); from = c; }
    if (now) { was = now; last = i; }
  }
  return [...out, h.slice(from)].filter(q => q.length > 1);
}

/** Which way two legs go once their shared stretch is over: metres the second ends up to the right of the first, seen along the first. */
function parting({ a, b, A, B, way }, end) {
  const i = end ? A.length - 1 : 0, out = end ? 1 : -1, p = at(a.l.track, A[i] - (end ? 1 : -1)); let sum = 0;
  for (const m of [300, 600, 900, 1200]) {
    const da = A[i] + out * m, db = B[i] + out * way * m;
    if (da < a.from || da > a.to || db < b.from || db > b.to) break;
    const q = at(a.l.track, da).p, r = at(b.l.track, db).p, dx = (r[0] - q[0]) * Math.cos(q[1] * RAD) * M, dy = (r[1] - q[1]) * M;
    sum += Math.max(-300, Math.min(300, dx * p.n - dy * p.e));
  }
  return sum;
}

/** The distance on the other leg of a shared stretch that matches distance d on this one. */
function across(run, leg, d) {
  const [X, Y, way] = leg === run.a ? [run.A, run.B, 1] : [run.B, run.A, run.way]; let lo = 0, hi = X.length - 1;
  if ((d - X[0]) * way <= 0) return Y[0] + (d - X[0]) * run.way; if ((d - X[hi]) * way >= 0) return Y[hi] + (d - X[hi]) * run.way;
  while (hi - lo > 1) { const m = lo + hi >> 1; (X[m] - d) * way <= 0 ? lo = m : hi = m; }
  return Y[lo] + (Y[hi] - Y[lo]) * (d - X[lo]) / (X[hi] - X[lo] || 1);
}
const holds = (run, leg, d) => { const X = leg === run.a ? run.A : run.B, p = X[0], q = X[X.length - 1]; return d >= Math.min(p, q) - 1 && d <= Math.max(p, q) + 1; };

/** Everyone in the corridor at one spot: Map(leg -> { d, way }), way being its direction against the leg asked about. via collects the shared stretches. */
function together(leg, d, via = new Set()) {
  const all = new Map([[leg, { d, way: 1 }]]);
  for (const [g, p] of all) for (const r of g.runs) if (holds(r, g, p.d)) { via.add(r); const o = r.a === g ? r.b : r.a; if (!all.has(o)) all.set(o, { d: across(r, g, p.d), way: p.way * r.way }); }
  return all;
}

/** Give every leg its places: leg.steps = [{ from, to, side, wide }]. */
function place(group, legs, runs) {
  // Lines rarely join or part at exactly the same spot. Ends of shared stretches that nearly coincide are made to coincide.
  const marks = new Map(legs.map(g => [g, []])), close = group.taper * .75;
  for (const r of [...runs].sort((p, q) => (q.A[q.A.length - 1] - q.A[0]) - (p.A[p.A.length - 1] - p.A[0]))) for (const end of [0, 1]) {
    const i = end ? r.A.length - 1 : 0, by = (g, d) => marks.get(g).filter(m => Math.abs(m - d) < close).sort((p, q) => Math.abs(p - d) - Math.abs(q - d))[0];
    const ma = by(r.a, r.A[i]), mb = ma === undefined ? by(r.b, r.B[i]) : undefined;
    const da = ma ?? (mb === undefined ? r.A[i] : across(r, r.b, mb)), db = mb ?? (ma === undefined ? r.B[i] : across(r, r.a, ma));
    trim(r, end, Math.max(r.a.from, Math.min(r.a.to, da)), Math.max(r.b.from, Math.min(r.b.to, db)));
  }
  function trim(r, end, da, db) {
    const inside = r.A.map(d => end ? d < da - 1 : d > da + 1); r.A = r.A.filter((_, i) => inside[i]); r.B = r.B.filter((_, i) => inside[i]);
    end ? (r.A.push(da), r.B.push(db)) : (r.A.unshift(da), r.B.unshift(db));
    marks.get(r.a).push(da); marks.get(r.b).push(db);
  }
  for (const r of runs) for (const i of [0, r.A.length - 1]) for (const [g, p] of together(r.a, r.A[i])) g.cuts.push(p.d);

  const tiny = group.taper / 15, spots = new Map(); // every corridor once, however many legs lead to it
  for (const g of legs) {
    const cuts = [g.from]; for (const d of g.cuts.sort((p, q) => p - q)) if (d > cuts[cuts.length - 1] + tiny && d < g.to - tiny) cuts.push(d); cuts.push(g.to);
    g.steps = cuts.slice(1).map((to, i) => ({ from: cuts[i], to }));
  }
  const within = (g, d) => g.steps.find(s => d <= s.to) || g.steps[g.steps.length - 1];
  for (const g of legs) for (const s of g.steps) {
    const via = new Set(), all = together(g, (s.from + s.to) / 2, via), first = [...all.keys()].reduce((p, q) => q.i < p.i ? q : p), lead = all.get(first), home = within(first, lead.d);
    const key = first.i + '/' + first.steps.indexOf(home) + '/' + [...all.keys()].map(q => q.i).sort((p, q) => p - q);
    if (!spots.has(key)) spots.set(key, corridor(new Map([...all].map(([q, p]) => [q, p.way * lead.way])), via));
    s.spot = spots.get(key); s.way = lead.way;
  }
  settle([...spots.values()]);
  for (const g of legs) for (const s of g.steps) { s.side = s.way * s.spot.sides.get(strand(s.spot, g.l)); s.wide = s.spot.sides.size; }
}

/** Light rail over or under a railroad, as on Market Street, steps to one side of it: the side on which most of its lines leave. */
function aside(slim, legs, rails) {
  const step = GROUPS[0].step, mine = legs.map((g, i) => ({ g, l: g.l, i, from: g.from, to: g.to, runs: [], s: sample(g.l.track, g.from, g.to, step) }));
  const theirs = rails.map((g, i) => ({ g, l: g.l, i: mine.length + i, from: g.from, to: g.to, runs: [], s: g.s })), spots = [];
  for (const r of overlaps({ step, near: 40, far: 120, bridge: 600, least: 700 }, [...mine, ...theirs], mine.length)) {
    const ends = [r.A[0], r.A[r.A.length - 1]], long = ends[1] - ends[0], m = at(r.a.l.track, (ends[0] + ends[1]) / 2), x = m.p[0] * Math.cos(37.7 * RAD) * M, y = m.p[1] * M;
    let spot = spots.find(s => Math.hypot(s.x - x, s.y - y) < Math.max(s.long, long) / 2 && Math.abs(s.e * m.e + s.n * m.n) > .7);
    if (!spot) spots.push(spot = { x, y, e: m.e, n: m.n, long: 0, wide: 0, to: [0, 0], legs: new Map() });
    if (long > spot.long) { spot.long = long; spot.ends = ends.map(d => at(r.a.l.track, d).p); }
    const rail = r.b.g.steps.find(s => (r.B[0] + r.B[r.B.length - 1]) / 2 <= s.to), left = Math.sign(r.right); // the railroad on the right: light rail to the left of it
    spot.wide = Math.max(spot.wide, rail ? rail.wide : 1); spot.to[0] -= left * m.n; spot.to[1] += left * m.e;
    const had = spot.legs.get(r.a.g) || ends; spot.legs.set(r.a.g, [Math.min(had[0], ends[0]), Math.max(had[1], ends[1])]);
  }
  for (const g of legs) for (const s of g.steps) s.side *= slim;
  for (const spot of spots) for (const [g, own] of spot.legs) {
    const [from, to] = spot.ends.map((p, i) => { const [off, d] = nearest(g.l.track, p); return off < 200 ? d : own[i]; }).sort((p, q) => p - q), m = at(g.l.track, (from + to) / 2);
    const way = spot.to[0] * -m.n + spot.to[1] * m.e > 0 ? -1 : 1, steps = [];
    for (const s of g.steps) {
      const cuts = [s.from, ...[from, to].filter(d => d > s.from + 60 && d < s.to - 60), s.to];
      for (let i = 1; i < cuts.length; i++) { const c = (cuts[i - 1] + cuts[i]) / 2; steps.push({ ...s, from: cuts[i - 1], to: cuts[i], ...(c > from && c < to && { side: s.side + way * (spot.wide / 2 + s.wide * slim / 2 + .3), wide: s.wide + spot.wide }) }); }
    }
    g.steps = steps;
  }
}

// Lines of one railroad in one color share a place, called a strand; a line that ORDER leaves out rides along on a listed line's strand.
const tag = l => l.sys.key + l.color, strand = (spot, l) => spot.guest.get(tag(l)) || tag(l);
/** One corridor: ways (leg -> direction against its first leg), runs (the shared stretches there), own (strand -> its first line), sides (strand -> place). */
function corridor(ways, runs) {
  const own = new Map(), guest = new Map(), ls = [...ways.keys()].map(g => g.l);
  for (const l of ls) if (l.order >= 0) { const o = own.get(tag(l)); if (!o || l.order < o.order) own.set(tag(l), l); }
  for (const l of ls) if (!own.has(tag(l))) { const hosts = [...own.values()].filter(o => o.sys === l.sys).sort((p, q) => q.order - p.order); guest.set(tag(l), hosts.length ? tag(hosts[0]) : tag(l)); if (!hosts.length) own.set(tag(l), l); }
  return { ways, runs, own, guest, sides: new Map(), sign: 0 };
}

/** Put the lines of every corridor in order, left to right as its first leg travels, and count off their places from the middle. */
function settle(spots) {
  // The same two lines keep the same order wherever they run together, so corridors that share two lines are turned the same way round.
  const by = new Map(), links = new Map(spots.map(s => [s, []]));
  for (const s of spots) for (const [a, wa] of s.ways) for (const [b, wb] of s.ways) {
    if (b.i <= a.i || b.l.sys !== a.l.sys || strand(s, a.l) === strand(s, b.l)) continue;
    const pair = a.i + ',' + b.i + ',' + wa * wb, had = by.get(pair);
    if (!had) by.set(pair, { s, wa }); else { links.get(s).push([had.s, had.wa * wa]); links.get(had.s).push([s, had.wa * wa]); }
  }
  for (const start of spots) {
    if (start.sign) continue;
    const all = [start]; start.sign = 1;
    for (const s of all) for (const [o, w] of links.get(s)) if (!o.sign) { o.sign = s.sign * w; all.push(o); }
    // Of the two ways round, take the one with fewer lines crossing where they part.
    let vote = 0; const seen = new Set();
    for (const s of all) for (const r of s.runs) {
      if (seen.has(r) || r.a.l.sys !== r.b.l.sys || strand(s, r.a.l) === strand(s, r.b.l)) continue;
      seen.add(r); vote += Math.sign(r.right) * s.ways.get(r.a) * s.sign * Math.sign(s.own.get(strand(s, r.b.l)).order - s.own.get(strand(s, r.a.l)).order);
    }
    if (vote < 0) for (const s of all) s.sign *= -1;
  }
  for (const s of spots) {
    const systems = [...new Set([...s.own.values()].map(l => l.sys))], pull = new Map(systems.map(y => [y, 0]));
    if (systems.length > 1) for (const r of s.runs) if (r.a.l.sys !== r.b.l.sys) { const v = Math.sign(r.right) * s.ways.get(r.a); pull.set(r.b.l.sys, pull.get(r.b.l.sys) + v); pull.set(r.a.l.sys, pull.get(r.a.l.sys) - v); }
    const row = systems.sort((p, q) => pull.get(p) - pull.get(q)).flatMap(y => [...s.own].filter(([, l]) => l.sys === y).sort((p, q) => (p[1].order - q[1].order) * s.sign));
    row.forEach(([k], i) => s.sides.set(k, i - (row.length - 1) / 2));
  }
}

/** From steps to a smooth profile for the whole line, and the pieces to draw. */
function draw(l) {
  const { taper } = l.group, X = [], Y = [], cuts = [];
  for (const g of l.legs) {
    const ramps = [];
    for (let i = 1; i < g.steps.length; i++) {
      const p = g.steps[i - 1], q = g.steps[i]; if (p.side === q.side) continue;
      // While lines are together each holds its place: the change happens where the corridor is narrower.
      const by = q.side - p.side, slim = q.wide < p.wide ? q : p, long = Math.max(taper / 3, Math.min(taper * Math.max(1, Math.abs(by)), (slim.to - slim.from) / 2)), from = q.from + (Math.sign(p.wide - q.wide) - 1) * long / 2;
      ramps.push({ from: Math.max(g.from, Math.min(g.to - long, from)), long, by });
    }
    const side = d => ramps.reduce((v, { from, long, by }) => { const t = Math.max(0, Math.min(1, (d - from) / long)); return v + by * t * t * (3 - 2 * t); }, g.steps[0].side);
    const spots = [...new Set([g.from, ...ramps.flatMap(r => { const n = Math.ceil(60 * Math.max(1, Math.abs(r.by))); return Array.from({ length: n + 1 }, (_, i) => r.from + r.long * i / n); }), g.to])].sort((p, q) => p - q);
    let held = 1e9, before = 0;
    spots.forEach((d, i) => {
      const v = side(d), flat = i < spots.length - 1 && Math.abs(side(spots[i + 1]) - v) < 1e-6 && spots[i + 1] - d > taper / 30;
      X.push(d); Y.push(v);
      if (i < spots.length - 1 && (flat || before || Math.abs(side(spots[i + 1]) - held) > .1)) { cuts.push(d); held = v; }
      before = flat;
    });
  }
  l.places = { x: Float64Array.from(X), y: Float32Array.from(Y) };
  l.pieces = cuts.map((from, i) => { const to = cuts[i + 1] ?? l.track.len; return { coords: slice(l.track, from, to), side: Math.round((value(l.places, from + .01) + value(l.places, to - .01)) * 500) / 1000 + 0 }; });
}
function slice(track, from, to) {
  const pts = [at(track, from).p];
  for (let i = 0; i < track.cum.length; i++) if (track.cum[i] > from + .5 && track.cum[i] < to - .5) pts.push(track.line[i]);
  return [...pts, at(track, to).p];
}

// --- the trains ----------------------------------------------------------------------------------------------------------
/** The places of a line, carried over to another version of its track: the other direction, a shorter run, a way round. */
function along(l, track) {
  if (track === l.track) return l.places; if (!l.all.some(x => x.places.y.some(Boolean))) return ALONE;
  const legs = l.all.flatMap(x => x.legs);
  const { step, far, taper } = l.group, X = [], Y = [], cuts = turns(track);
  for (let c = 1; c < cuts.length; c++) {
    const s = sample(track, cuts[c - 1], cuts[c], step / 2); let g = null, m = 0, best, any, skip = 0;
    for (let i = 0; i < s.n; i++) {
      const x = s.x[i], y = s.y[i], e = s.e[i], v = s.v[i], look = (leg, from, to) => {
        const o = leg.s;
        for (let j = Math.max(0, from); j <= to && j < o.n; j++) {
          const h = (x - o.x[j]) ** 2 + (y - o.y[j]) ** 2; if (h < any) any = h;
          if (h < best && Math.abs(o.e[j] * e + o.v[j] * v) > .6) { best = h; g = leg; m = j; }
        }
      };
      best = any = 1e12;
      if (g) look(g, m - 2, m + 2);
      if (best > step * step && s.d[i] >= skip) { best = any = 1e12; for (const o of legs) look(o, 0, o.s.n); skip = s.d[i] + Math.sqrt(any) - far; } // far away: no need to look again for a while
      let side = NaN;
      if (best < far * far) { const o = g.s, way = Math.sign(o.e[m] * e + o.v[m] * v), d = o.d[m] + (x - o.x[m]) * o.e[m] + (y - o.y[m]) * o.v[m]; side = way * value(g.l.places, Math.max(g.from + .01, Math.min(g.to - .01, d))); }
      X.push(s.d[i]); Y.push(side);
    }
  }
  // Where this version leaves the drawn track, it goes straight from one side to the other, or back to its own track if it stays away for long.
  for (let i = 0; i < Y.length; i++) if (Number.isNaN(Y[i])) {
    let j = i; while (j < Y.length && Number.isNaN(Y[j])) j++;
    const p = i ? Y[i - 1] : j < Y.length ? Y[j] : 0, q = j < Y.length ? Y[j] : p, d0 = X[Math.max(0, i - 1)], d1 = X[Math.min(j, X.length - 1)], long = d1 - d0 > 4 * taper;
    for (let k = i; k < j; k++) { const f = (X[k] - d0) / (d1 - d0 || 1); Y[k] = long ? Math.max(0, 1 - (X[k] - d0) / taper) * (i ? p : 0) + Math.max(0, 1 - (d1 - X[k]) / taper) * (j < Y.length ? q : 0) : p + (q - p) * f; }
    i = j;
  }
  return thin(X, Y);
}
