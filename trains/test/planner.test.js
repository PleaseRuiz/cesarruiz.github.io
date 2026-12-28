// The trip planner against a slow search that is easy to trust, and against what someone who lives here would expect. Real timetables, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { line } from '../lib/look.js';
import { runsOn, apply } from '../lib/engine.js';
import { all } from './frozen.js';
import { hav } from '../lib/geo.js';
import { dayOf } from '../lib/time.js';
import { network, options, plans, spot } from '../lib/planner.js';

const S = all();
const sysOf = key => S.find(s => s.key === key), st = (key, name) => { const sys = sysOf(key), i = sys.stations.findIndex(x => x[0] === name); assert.ok(i >= 0, `${key} ${name}`); return { sys, i }; };
const at = (ymd, h, m = 0) => dayOf(ymd).zero + h * 3600 + m * 60, WED = '20270113', ask = (from, to, t, more) => plans({ systems: S, from, to, at: t, ...more });
const rides = j => j.legs.filter(l => l.kind === 'ride'), ids = j => rides(j).map(l => l.run.sys.key), stop = (l, k) => l.run.sys.stations[l.run.pat.stops[k]][0], best = l => l.find(j => j.best);
let seed = 7; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); }, any = () => { const sys = S[rnd(S.length)]; return { sys, i: rnd(sys.stations.length) }; };
const PACE = 1.3 / 1.25;

// Soonest arrival with 1 to 5 rides, round by round: ride every train that can be caught from every stop, then walk. It shares only the list of walks with the planner.
function slow(from, to, t, hours) {
  const net = network(S), N = net.nodes.length, metres = (p, n) => p.sys === n.sys && p.i === n.i ? 0 : hav(spot(p), n.p), out = [];
  const runs = [...new Set(S.flatMap(s => [...runsOn(s, t), ...runsOn(s, t + hours * 3600)]))].filter(r => !r.cancelled && r.A.at(-1) > t && r.D[0] < t + hours * 3600);
  let ready = net.nodes.map(n => metres(from, n) <= 1200 ? t + metres(from, n) * PACE : Infinity);
  for (let k = 0; k < 5; k++) {
    const there = Array(N).fill(Infinity);
    for (const r of runs) { const n = net.along.get(r.pat); let on = false; for (let i = 0; i < n.length; i++) { if (on && !r.pat.noexit?.includes(i)) there[n[i]] = Math.min(there[n[i]], r.A[i]); if (r.D[i] >= ready[n[i]] && !r.pat.noentry?.includes(i)) on = true; } }
    out.push(Math.min(out[k - 1] ?? Infinity, ...net.nodes.map((n, i) => metres(to, n) <= 1200 ? there[i] + metres(to, n) * PACE : Infinity)));
    ready = net.into.map(l => Math.min(...l.map(([v, s]) => there[v] + s)));
  }
  return out;
}

// A journey must hold together: trains that exist, changes that can be made, legs that join up.
function sound(j) {
  let t = j.dep, last = null;
  for (const l of j.legs) {
    assert.ok(l.dep >= t - .01 && l.arr > l.dep, 'in order'); t = l.arr;
    if (l.kind === 'ride') {
      const { run, from, to } = l; assert.ok(from < to && run.D[from] === l.dep && run.A[to] === l.arr && !run.cancelled && !run.pat.noentry?.includes(from) && !run.pat.noexit?.includes(to)); const p = run.sys.stations[run.pat.stops[from]];
      if (last) assert.ok(hav(last, [p[1], p[2]]) < 5, 'boards where it is'); const q = run.sys.stations[run.pat.stops[to]]; last = [q[1], q[2]];
    } else { if (last) assert.ok(hav(last, l.from.p) < 5, 'walks from where it is'); assert.ok(Math.abs(l.secs - (l.arr - l.dep)) < .01 && l.metres > 0); last = l.to.p; }
  }
  assert.equal(j.legs.length ? j.legs.at(-1).arr : j.arr, j.arr); assert.equal(j.changes, Math.max(0, rides(j).length - 1));
  for (let i = 1; i < rides(j).length; i++) assert.notEqual(rides(j)[i].run, rides(j)[i - 1].run, 'one ride is one leg');
}

test('240 random trips arrive as early as the slow search finds, for every number of rides', () => {
  const days = [WED, '20270116', '20270117', '20261225', '20261231']; let found = 0;
  for (let n = 0; n < 240; n++) {
    const from = any(), to = any(), t = at(days[rnd(days.length)], 4 + rnd(21), rnd(60)); if (hav(spot(from), spot(to)) < 1300) continue;
    const list = options({ systems: S, from, to, at: t }), name = `${from.sys.key} ${from.i} to ${to.sys.key} ${to.i} at ${t}`; list.forEach(sound);
    const ref = slow(from, to, t, 5), limit = Math.min(...ref) + 5400;
    for (let k = 0; k < 5; k++) {
      const got = Math.min(...list.filter(j => j.changes <= k && j.dep >= t).map(j => j.arr)); if (!(ref[k] < limit) || ref[k] > t + 3 * 3600) continue;
      found++; assert.ok(Math.abs(got - ref[k]) < 1, `${name}, ${k + 1} rides: ${got - t} against ${ref[k] - t}`);
    }
  }
  assert.ok(found > 300, `${found} compared`);
});

test('arriving by a time: nothing later would have done, and leaving then really gets you there', () => {
  let found = 0;
  for (let n = 0; n < 60; n++) {
    const from = any(), to = any(), t = at(WED, 8 + rnd(14), rnd(60)); if (hav(spot(from), spot(to)) < 1300) continue;
    const list = options({ systems: S, from, to, at: t, by: true }); if (!list.length) continue; list.forEach(sound);
    const last = Math.max(...list.map(j => j.dep)); assert.ok(list.every(j => j.arr <= t));
    if (last < t - 4 * 3600) continue; found++;
    assert.ok(Math.min(...slow(from, to, last - 1, 5)) <= t + 1, 'leaving then works'); assert.ok(Math.min(...slow(from, to, last + 61, 5)) > t, 'leaving a minute later does not');
  }
  assert.ok(found > 25, `${found} compared`);
});

test('the choices are few, sound, and none is pointless', () => {
  for (let n = 0; n < 80; n++) {
    const from = any(), to = any(), t = at(WED, 5 + rnd(18), rnd(60)), by = n % 3 === 0, l = ask(from, to, t, { by }); l.forEach(sound);
    assert.ok(l.length <= 4); if (l.length) assert.equal(l.filter(j => j.best).length, 1); assert.ok(l.slice(1).every((j, i) => by ? j.dep <= l[i].dep : j.dep >= l[i].dep), 'the soonest first; to be there by a time, the last that will do');
    for (const j of l) { assert.ok(by ? j.arr <= t + 1 : j.dep >= t); for (const o of l) if (o !== j) assert.ok(!(o.dep >= j.dep && o.arr <= j.arr && o.changes <= j.changes && o.walk <= j.walk), 'dominated'); }
  }
});

test('trips everyone here knows', () => {
  const go = (a, b, h = 8, m = 3) => ask(st(...a), st(...b), at(WED, h, m));
  let j = best(go(['bart', 'Antioch'], ['bart', 'SFO'])); assert.equal(j.changes, 0); // one Yellow train
  j = best(go(['bart', 'SFO'], ['bart', 'Downtown Berkeley'])); assert.ok(j.changes <= 1 && j.arr - j.dep < 75 * 60);
  for (const x of go(['caltrain', 'Palo Alto'], ['bart', '19th St Oakland'])) assert.ok(ids(x)[0] === 'caltrain' && ids(x).at(-1) === 'bart');
  j = go(['caltrain', 'San Jose Diridon'], ['smart', 'Santa Rosa Downtown'])[0]; assert.deepEqual([ids(j)[0], ...ids(j).slice(-2)], ['caltrain', 'ferry', 'smart']); // the ferry meets the train at Larkspur
  j = best(go(['amtrak', 'Sacramento'], ['bart', 'Embarcadero'])); assert.deepEqual([ids(j)[0], stop(rides(j)[0], rides(j)[0].to)], ['amtrak', 'Richmond']);
  j = best(go(['bart', 'Embarcadero'], ['muni', 'SF Zoo'])); assert.deepEqual(ids(j), ['muni']);
  for (const x of go(['bart', 'Richmond'], ['bart', 'Pittsburg / Bay Point'], 12)) { assert.equal(x.changes, 1); assert.ok(['MacArthur', '19th St Oakland', '12th St Oakland'].includes(stop(rides(x)[0], rides(x)[0].to))); }
});

test('no detours by cable car, no riding for what is a short walk', () => {
  const l = ask(st('bart', 'Powell St'), st('bart', 'Embarcadero'), at(WED, 12)); assert.ok(l.every(j => !rides(j).some(r => ['CA', 'PH', 'PM'].includes(line(r.run.sys, r.run.pat.route).id))));
  const [near] = ask(st('bart', 'Millbrae'), st('caltrain', 'Millbrae'), at(WED, 12)); assert.ok(near.legs.length === 1 && near.legs[0].kind === 'walk' && near.walk < 120);
  assert.deepEqual(ask(st('bart', 'Fremont'), st('bart', 'Fremont'), at(WED, 12)).map(j => j.legs.length), [0]);
});

test('late at night it offers the first trains of the morning; on Christmas SMART waits until the 26th', () => {
  const t = at(WED, 25, 30), l = ask(st('bart', 'Fremont'), st('bart', 'Daly City'), t); assert.ok(l.length && l.every(j => j.dep > at('20270114', 4) && j.dep < at('20270114', 9)));
  const x = ask(st('smart', 'San Rafael'), st('smart', 'Petaluma Downtown'), at('20261225', 9)); assert.ok(x.length && x.every(j => j.dep > at('20261226', 5)));
});

test('nobody is left waiting on the street all night', () => {
  const l = ask(st('muni', 'Ocean Beach'), st('bart', 'Rockridge'), at(WED, 23, 36)); assert.ok(l.length); for (const j of l) assert.ok(j.arr - j.dep < 2 * 3600, `${(j.arr - j.dep) / 60} min`);
});

test('a spot on the map: walk to the train, and from it', () => {
  const from = { at: [-122.4783, 37.8078], name: 'Golden Gate Bridge' }, to = { at: [-122.2595, 37.8719], name: 'Campus' }, l = ask(from, to, at(WED, 14)); assert.ok(l.length); l.forEach(sound);
  for (const j of l) { assert.equal(j.legs[0].kind, 'walk'); assert.equal(j.legs[0].from.name, 'Golden Gate Bridge'); assert.equal(j.legs.at(-1).to.name, 'Campus'); }
});

test('live lateness and cancelled trains count', () => {
  const sys = sysOf('caltrain'), from = st('caltrain', 'Palo Alto'), to = st('caltrain', 'San Francisco'), t = at(WED, 10), first = ask(from, to, t)[0], r = rides(first)[0];
  sys.live = { trips: new Map([[r.run.trip[0], { cancelled: true }]]) }; apply(sys); assert.ok(ask(from, to, t).every(j => rides(j)[0].run !== r.run));
  sys.live = { trips: new Map([[r.run.trip[0], { stops: [{ k: 0, dep: r.run.base + r.run.prof[1] + 600 }] }]]) }; apply(sys);
  const late = ask(from, to, t).find(j => rides(j)[0].run === r.run); if (late) assert.ok(late.dep > first.dep + 500);
  sys.live = null; apply(sys); assert.equal(ask(from, to, t)[0].dep, first.dep);
});

test('quick enough to answer while you type', () => {
  const list = []; for (let n = 0; n < 40; n++) { const a = any(), b = any(), t = performance.now(); ask(a, b, at(WED, 7 + rnd(12))); list.push(performance.now() - t); }
  list.sort((a, b) => a - b); console.log(`# median ${list[20].toFixed(0)} ms, slowest ${list[39].toFixed(0)} ms`); assert.ok(list[20] < 150, `median ${list[20]} ms`);
});

test('nobody is sent to a train that lets nobody on, nor told to get off where the doors stay shut', () => {
  const amtrak = sysOf('amtrak'), at3 = at('20261229', 15, 12), no = j => rides(j).map(l => l.run.trip[1]);
  for (const [a, b] of [['Sacramento', 'Emeryville'], ['Sacramento', 'Martinez'], ['Davis', 'Richmond']]) { const l = plans({ systems: [amtrak], from: st('amtrak', a), to: st('amtrak', b), at: at3 }); assert.ok(l.length); assert.ok(l.every(j => !no(j).includes('5')), `${a} to ${b}: ${l.map(no)}`); }
  assert.deepEqual(no(best(plans({ systems: [amtrak], from: st('amtrak', 'Roseville'), to: st('amtrak', 'Emeryville'), at: at('20261229', 14) }))), ['5'], 'from Roseville it is the train to take');
  const { pat } = runsOn(amtrak, at3).find(r => r.trip[1] === '5' && r.ymd === '20261229'); pat.noexit = [pat.stops.length - 1];
  try { for (const by of [false, true]) { const l = plans({ systems: [amtrak], from: st('amtrak', 'Roseville'), to: st('amtrak', 'Emeryville'), at: at('20261229', by ? 18 : 14), by }); assert.ok(l.length); l.forEach(sound); } } finally { delete pat.noexit; }
});
