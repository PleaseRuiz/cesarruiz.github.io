// Trips from one place to another over all the railroads at once. Plain data in, plain data out.
//
// Every hop of every train (from one stop to its next) goes into one list in order of departure. Reading that list backwards once, and
// remembering for every platform "if you are here by this time, with so many rides, you arrive then", gives all the trips worth taking.
// The method is known as a connection scan with profiles. It uses run.A and run.D, so live lateness counts.
import { runsOn } from './engine.js';
import { hav } from './geo.js';

const PACE = 1.3 / 1.25; // seconds of walking per metre of straight line: streets make it 1.3 times longer, at 1.25 metres a second
const FAR = 1200, RIDES = 5, TINY = 1e-5; // walks between stations in metres; most rides in a trip; weight of comfort, which only ever settles a tie
const CHANGE = { bart: 120, caltrain: 120, smart: 120, amtrak: 180, muni: 60, vta: 60, ferry: 240 }; // seconds to change trains within a station

// BART's platforms 1 and 3, and 2 and 4, face each other: its trains wait for one another there, so changing takes no time. The airport shuttle leaves from upstairs.
const side = (sys, id) => sys.key !== 'bart' ? '' : /-\d$/.test(id) ? +id.slice(-1) % 2 : 'up';

/** Platforms and the walks between them, for a list of railroads. Kept until the list changes. */
let kept = null;
export function network(systems) {
  const list = [...systems.values()]; if (kept?.list.length === list.length && kept.list.every((s, i) => s === list[i])) return kept;
  const nodes = [], along = new Map(), of = new Map();
  for (const sys of list) for (const pat of sys.patterns) along.set(pat, Int32Array.from(pat.stops, (i, k) => {
    const at = side(sys, pat.ids[k]), key = `${sys.key}/${i}/${at}`;
    if (!of.has(key)) { of.set(key, nodes.length); nodes.push({ sys, i, at, p: [sys.stations[i][1], sys.stations[i][2]], pats: new Set() }); }
    if (k < pat.stops.length - 1) nodes[of.get(key)].pats.add(pat);
    return of.get(key);
  }));
  // From each platform, the walks worth taking: to the two nearest stations of every train that does not call here anyway.
  const into = nodes.map(() => []);
  nodes.forEach((v, a) => {
    into[a].push([a, v.sys.key === 'bart' ? 0 : CHANGE[v.sys.key], 0]);
    for (const [b, metres] of near(nodes, v.p, FAR, v.pats)) {
      const w = nodes[b]; if (b === a) continue;
      if (w.sys === v.sys && w.i === v.i) into[b].push([a, v.at === 'up' || w.at === 'up' ? 240 : 120, 0]);
      else into[b].push([a, Math.max(150, metres * PACE + 90), metres * PACE]);
    }
  });
  return kept = { list, nodes, along, into };
}

/** Platforms within reach of a spot, as [index, metres], leaving out those where every train also calls at two nearer ones. */
function near(nodes, p, far, known = new Set()) {
  const seen = new Map([...known].map(x => [x, 2]));
  return nodes.map((n, i) => [i, hav(p, n.p)]).filter(x => x[1] <= far).sort((a, b) => a[1] - b[1]).filter(([i]) => {
    let news = false; for (const x of nodes[i].pats) { const n = seen.get(x) || 0; if (n < 2) { news = true; seen.set(x, n + 1); } }
    return news;
  });
}

/** Where a trip can start or end: platform index -> seconds on foot. A station's own platforms take none. */
function doors(net, place, ending) {
  const p = spot(place), out = new Map(), all = net.nodes.map((n, i) => [i, hav(p, n.p)]).sort((a, b) => a[1] - b[1]);
  if (place.sys) net.nodes.forEach((n, i) => { if (n.sys === place.sys && n.i === place.i) out.set(i, 0); });
  let l = ending ? all.filter(x => x[1] <= FAR) : near(net.nodes, p, FAR);
  if (!place.sys && l.length < 3) l = all.slice(0, 4).filter(x => x[1] < 6000);
  for (const [i, m] of l) if (!out.has(i)) out.set(i, m * PACE);
  return out;
}
export const spot = place => place.sys ? [place.sys.stations[place.i][1], place.sys.stations[place.i][2]] : place.at;
const named = place => place.sys ? place.sys.stations[place.i][0] : place.name || 'Your spot';

/** Every hop between two times, sorted by departure. no: 1 where nobody may get on, 2 where nobody may get off. */
function hops(net, t0, t1) {
  const runs = new Set(); let n = 0;
  for (const sys of net.list) for (let t = t0; ; t = Math.min(t + 86400, t1)) {
    for (const r of runsOn(sys, t)) if (!r.cancelled && r.A[r.A.length - 1] > t0 && r.D[0] < t1) runs.add(r);
    if (t >= t1) break;
  }
  const list = [...runs]; for (const r of list) n += r.A.length - 1;
  const h = { runs: list, t0, run: new Int32Array(n), k: new Int16Array(n), u: new Int32Array(n), v: new Int32Array(n), dep: new Float64Array(n), arr: new Float64Array(n), no: new Uint8Array(n), n: 0, order: null }; let c = 0;
  list.forEach((r, i) => {
    const at = net.along.get(r.pat), { noentry, noexit } = r.pat;
    for (let k = 0; k < at.length - 1; k++) if (r.D[k] >= t0 && r.A[k + 1] <= t1) { h.no[c] = (noentry?.includes(k) ? 1 : 0) + (noexit?.includes(k + 1) ? 2 : 0); h.run[c] = i; h.k[c] = k; h.u[c] = at[k]; h.v[c] = at[k + 1]; h.dep[c] = r.D[k] - t0; h.arr[c] = r.A[k + 1] - t0; c++; }
  });
  const keys = new Float64Array(c); for (let i = 0; i < c; i++) keys[i] = Math.floor(h.dep[i] * 8) * 524288 + i;
  keys.sort(); h.order = Int32Array.from(keys, x => x % 524288); h.n = c; return h;
}

/** Forwards: the soonest arrival leaving at the start of the list, and which hops can be caught at all. */
function soonest(net, h, from, to) {
  const ready = new Float64Array(net.nodes.length).fill(Infinity), on = new Uint8Array(h.runs.length), used = new Uint8Array(h.n), out = net.out ||= turn(net.into); let best = Infinity;
  for (const [i, s] of from) ready[i] = s;
  for (const c of h.order) {
    if (h.dep[c] > best + 14400) break;
    if (!on[h.run[c]]) { if (h.no[c] & 1 || ready[h.u[c]] > h.dep[c]) continue; on[h.run[c]] = 1; }
    used[c] = 1; if (h.no[c] & 2) continue; const v = h.v[c], arr = h.arr[c];
    for (const [w, s] of out[v]) if (arr + s < ready[w]) ready[w] = arr + s;
    if (to.has(v)) best = Math.min(best, arr + to.get(v));
  }
  return { best, used };
}
function turn(into) { const out = into.map(() => []); into.forEach((l, w) => { for (const [v, s] of l) out[v].push([w, s]); }); return out; }

/**
 * Backwards: all trips for which no other leaves as late, arrives as early and has as few rides. until: latest arrival; slack: how long
 * before the latest departure to stop looking. Times are seconds after h.t0.
 */
function profile(net, h, from, to, { used, until, slack = Infinity }) {
  const N = net.nodes.length, R = RIDES, end = new Float64Array(N).fill(Infinity), first = Array(N); // node N is the start itself
  for (const [i, s] of to) end[i] = s;
  for (const [i, s] of from) first[i] = s;
  const stay = new Float64Array(h.runs.length * R).fill(Infinity), off = new Int32Array(h.runs.length * R); // per train and rides left: arrival if you stay on, and the hop to get off after
  const top = new Int32Array(N + 1).fill(-1), next = [], dep = [], val = [], on = [], out = []; // per platform a chain of entries, earliest departure first
  const at = (node, t) => { let e = top[node]; while (e >= 0 && dep[e] < t) e = next[e]; return e; };
  let latest = -1;

  function put(node, t, c, r, extra) {
    let before = -1, e = top[node]; while (e >= 0 && dep[e] < t) { before = e; e = next[e]; }
    let news = false, least = Infinity; const vals = [], ons = [], outs = [];
    for (let k = 0; k < R; k++) {
      const x = stay[r * R + k] + extra, y = e >= 0 ? val[e * R + k] : Infinity, mine = x < y - 1e-9 && x < least - .5;
      if (mine) { news = true; vals.push(x); ons.push(c); outs.push(off[r * R + k]); } else { vals.push(y < least - .5 ? y : Infinity); ons.push(e >= 0 ? on[e * R + k] : -1); outs.push(e >= 0 ? out[e * R + k] : -1); }
      least = Math.min(least, vals[k]);
    }
    if (!news) return;
    const me = dep.length; dep.push(t); next.push(e); val.push(...vals); on.push(...ons); out.push(...outs);
    if (before < 0) top[node] = me; else next[before] = me;
    // Whoever is here earlier can wait for this one too.
    for (let q = top[node]; q !== me; q = next[q]) for (let k = 0; k < R; k++) if (vals[k] < val[q * R + k] - 1e-9) { val[q * R + k] = vals[k]; on[q * R + k] = ons[k]; out[q * R + k] = outs[k]; }
    if (node === N && latest < 0) latest = t;
  }

  for (let j = h.n - 1; j >= 0; j--) {
    const c = h.order[j]; if (used && !used[c]) continue; const arr = h.arr[c]; if (arr > until) continue;
    if (latest >= 0 && h.dep[c] < latest - slack) break;
    const r = h.run[c], v = h.v[c], shut = h.no[c] & 2, e = shut ? -1 : at(v, arr), tight = e >= 0 ? Math.max(0, 120 - (dep[e] - arr)) * TINY : 0; let least = Infinity, any = false;
    for (let k = 0; k < R; k++) {
      const i = r * R + k; let x = stay[i];
      if (!k && !shut && end[v] < Infinity && arr + end[v] <= until) { const y = arr + end[v] * (1 + TINY); if (y < x - 1e-9) { x = y; off[i] = c; } }
      if (k && e >= 0 && val[e * R + k - 1] + tight < x - 1e-9) { x = val[e * R + k - 1] + tight; off[i] = c; }
      if (x >= least - .5) x = Infinity; // more rides and no earlier: never worth it
      stay[i] = x; if (x < Infinity) { any = true; least = x; }
    }
    if (!any || h.no[c] & 1) continue;
    const u = h.u[c], t = h.dep[c];
    for (const [w, s, walk] of net.into[u]) if (t - s >= 0) put(w, t - s, c, r, walk * TINY);
    if (first[u] !== undefined && t - first[u] >= 0) put(N, t - first[u], c, r, first[u] * TINY);
  }

  // Follow each entry of the start to its end.
  const trips = [];
  for (let e = top[N]; e >= 0; e = next[e]) for (let k = 0; k < R; k++) {
    const own = on[e * R + k]; if (!(val[e * R + k] < Infinity) || (next[e] >= 0 && val[next[e] * R + k] <= val[e * R + k] + 1e-9)) continue; // a later start does as well
    const rides = []; let q = e, left = k;
    for (let c = own; ;) {
      const x = out[q * R + left]; rides.push([c, x]); if (!left) break;
      q = at(h.v[x], h.arr[x]); left--; c = on[q * R + left];
    }
    trips.push({ dep: dep[e], arr: h.arr[rides[k][1]] + end[h.v[rides[k][1]]], rides });
  }
  return trips;
}

/** Everything worth considering, before taste: trips as { dep, arr, walk, changes, legs }, times in seconds since 1970. */
export function options({ systems, from, to, at, by = false, wide = 0 }) {
  const net = network(systems), a = doors(net, from, false), b = doors(net, to, true), A = spot(from), B = spot(to); if (!a.size || !b.size) return [];
  let h, trips = [];
  for (const hours of [5, 32]) {
    h = by ? hops(net, at - hours * 3600, at) : hops(net, at, at + hours * 3600);
    if (by) trips = profile(net, h, a, b, { until: at - h.t0, slack: 5400 + wide });
    else { const { best, used } = soonest(net, h, a, b); if (best < Infinity && (hours > 5 || best + 3600 + wide < hours * 3600)) trips = profile(net, h, a, b, { used, until: best + 5400 + wide }); }
    if (trips.length) break;
  }
  const near = (i, j) => { const u = net.nodes[i], v = net.nodes[j]; return u.sys === v.sys && u.i === v.i; }, place = i => ({ name: named(net.nodes[i]), p: net.nodes[i].p, sys: net.nodes[i].sys, i: net.nodes[i].i });
  const stroll = (x, y, metres, dep) => ({ kind: 'walk', from: x, to: y, secs: metres * PACE, metres: metres * 1.3, dep, arr: dep + metres * PACE });
  return trips.map(({ dep, rides }) => {
    const legs = []; let last = null;
    for (const [c, x] of rides) {
      const run = h.runs[h.run[c]], u = h.u[c], k = h.k[c], end = h.k[x] + 1;
      if (last === null) { if (a.get(u) > 0) legs.push(stroll({ name: named(from), p: A }, place(u), a.get(u) / PACE, h.t0 + dep)); }
      else if (!near(last, u)) legs.push(stroll(place(last), place(u), hav(net.nodes[last].p, net.nodes[u].p), legs[legs.length - 1].arr));
      legs.push({ kind: 'ride', run, from: k, to: end, dep: run.D[k], arr: run.A[end] }); last = h.v[x];
    }
    if (b.get(last) > 0) legs.push(stroll(place(last), { name: named(to), p: B }, b.get(last) / PACE, legs[legs.length - 1].arr));
    return { dep: legs[0].dep, arr: legs[legs.length - 1].arr, walk: legs.reduce((s, l) => s + (l.kind === 'walk' ? l.secs : 0), 0), changes: rides.length - 1, legs };
  });
}

// What a change of trains, a walk, a queue for a cable car or a wait of over 40 minutes on the way is worth in seconds, when two trips are compared.
const cable = l => l.kind === 'ride' && l.run.sys.key === 'muni' && ['CA', 'PH', 'PM'].includes(l.run.sys.routes[l.run.pat.route][0]);
const bother = j => 300 * j.changes + .6 * j.walk + 420 * j.legs.filter(cable).length + j.legs.reduce((s, l, i) => s + (i ? Math.max(0, l.dep - j.legs[i - 1].arr - 2400) : 0), 0);

/**
 * Up to `max` sensible trips: leave at `at`, in order of departure, or with by: true arrive by `at`, the last to leave first. place: { sys, i } (a station) or { at: [lon, lat], name }.
 * journey: { dep, arr, walk, changes, best, legs: [{ kind: 'ride', run, from, to, dep, arr } | { kind: 'walk', from: { name, p }, to, secs, metres, dep, arr }] }.
 * from and to index the run's stops. Being there already gives one journey without legs; nothing found gives an empty list.
 */
export function plans({ systems, from, to, at, by = false, max = 4 }) {
  const A = spot(from), B = spot(to), metres = hav(A, B), foot = metres * PACE;
  if ((from.sys && from.sys === to.sys && from.i === to.i) || metres < 25) return [{ dep: at, arr: at, walk: 0, changes: 0, legs: [], best: true }];
  let all = [];
  for (const wide of [0, 9000]) {
    all = options({ systems, from, to, at, by, wide }).filter(j => j.arr - j.dep < foot);
    all = all.filter(j => !all.some(o => o !== j && beats(o, j))); if (all.length >= 3) break;
  }
  // On foot: when it is not far, or when it gets there before any train would.
  const walk = { dep: by ? at - foot : at, arr: by ? at : at + foot, walk: foot, changes: 0, legs: [{ kind: 'walk', from: { name: named(from), p: A }, to: { name: named(to), p: B }, secs: foot, metres: metres * 1.3, dep: by ? at - foot : at, arr: by ? at : at + foot }] };
  if (foot < 1800 || (foot < 5400 && !all.some(j => by ? j.dep >= walk.dep : j.arr <= walk.arr))) all.push(walk);
  const worth = j => (by ? at - j.dep : j.arr - at) + bother(j);
  all.sort((x, y) => worth(x) - worth(y)); if (all[0]) all[0].best = true;
  return all.slice(0, max).sort((x, y) => (by ? y.dep - x.dep : x.dep - y.dep) || x.arr - y.arr); // who has to be there by a time looks for the last way that does it
}

// Whether trip o makes trip j pointless: as good in time but for a few minutes that its fewer changes and shorter walks are worth, or much quicker.
function beats(o, j) {
  const lost = Math.max(0, j.dep - o.dep) + Math.max(0, o.arr - j.arr), easier = bother(j) - bother(o);
  if (easier >= 0) return lost < easier || (lost === 0 && easier === 0 && (o.dep > j.dep || o.arr < j.arr));
  return lost === 0 && (o.dep - j.dep) + (j.arr - o.arr) > 600 - 2 * easier + .3 * (o.arr - o.dep);
}
