// Live reports: where the trains really are. Reads the railroads' public feeds and turns each into reports for plan() in engine.js.
import { runsOn, out, apply } from './engine.js';
import { nearest, at as along, hav, RAD, M } from './geo.js';
import { line } from './look.js';
import { RELAY, BART, BART_KEY, AMTRAKER } from '../settings.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const plain = id => String(id ?? '').replace(/^[A-Z][A-Z0-9]:/, ''); // 511 writes SF:11996421_M11 for San Francisco's trip 11996421_M11

/** Finds the run a railroad's trip id or train number means at time t: the one of that name whose hours are nearest. 129 also finds M129, a special day's name for it. */
function finder(sys, t) {
  const names = new Map(), add = (k, r) => { if (k) names.has(k) ? names.get(k).push(r) : names.set(k, [r]); }, digits = s => /^\D?\d{1,4}$/.test(s) ? '#' + s.replace(/\D/, '') : '';
  for (const r of runsOn(sys, t)) if (r.end > t - 10800 && r.start < t + 10800) { const [id, no] = r.trip; add(id, r); if (no !== id) add(no, r); add(digits(no || id), r); }
  const far = r => Math.max(r.start - t, t - r.end, 0);
  return id => { id = plain(id); const l = names.get(id) || names.get(digits(id)); return l && l.reduce((a, b) => far(b) < far(a) ? b : a); };
}

/** What a report said of stops now passed, kept when the next one mentions only those ahead. Without it the last leg would be redrawn at every station. */
function remember(sys, trips) {
  for (const [id, rep] of trips) {
    const old = sys.live?.trips.get(id); if (!old || old.date !== rep.date || !rep.stops[0]) continue;
    rep.stops.unshift(...old.stops.filter(s => s.k < rep.stops[0].k));
  }
  return trips;
}

// ---- BART: the open departures board ---------------------------------------------------------------------------

// Seconds a train stands at a platform before the departure the board counts down to. By station and direction; elsewhere 18.
const STAND = { 'MONT-S': 30, 'POWL-S': 30, 'WOAK-S': 30, 'WOAK-N': 30, 'CIVC-S': 24, '16TH-N': 24, 'DBRK-N': 24, 'DBRK-S': 24, 'NBRK-S': 24, 'WCRK-N': 24, 'PITT-N': 24, 'PITT-S': 24, 'DELN-S': 24, 'PLZA-S': 24, 'POWL-N': 24, 'MONT-N': 24, '12TH-N': 24,
  'DALY-S': 36, 'EMBR-S': 36, 'EMBR-N': 30, 'BAYF-N': 30, 'BAYF-S': 30, 'LAKE-N': 30, 'LAKE-S': 30, 'MCAR-N': 40, 'MCAR-S': 36, 'DALY-N': 40, 'COLM-N': 30, '19TH-N': 50, '19TH-S': 48, '12TH-S': 48, 'MLPT-S': 48, 'MLPT-N': 48, 'PLZA-N': 48, 'SBRN-S': 48, 'DELN-N': 48 };
const SAME = { MLBR: 'SFIA' }; // evening trains the timetable ends at the airport are shown on the board as going on to Millbrae

/** The board's own clock: { date: '12/23/2026', time: '07:52:48 PM PST' } as seconds since 1970. */
function boardTime({ date, time }) {
  const [mo, d, y] = date.split('/').map(Number), [, h, m, s, half, zone] = /(\d+):(\d+):(\d+) (.)M P(.)T/.exec(time);
  return Date.UTC(y, mo - 1, d, h % 12 + (half === 'P' ? 12 : 0) + (zone === 'D' ? 7 : 8), m, s) / 1000;
}

/**
 * Reads BART's board, poll after poll, for one system. Two facts found by comparing it with BART's trip feed make it precise:
 * "m minutes" means the train leaves within 30 seconds of m minutes after the board's own clock, so each reading is a window and
 * later readings narrow it; and the "delay" beside it is exact to the second once it reaches a minute (below that it shows 0).
 * The timetable is printed in whole minutes, but trains run to one kept in seconds. What the printed minute hides is the same for
 * every train with the same pattern and times, so all their windows together give it away.
 */
export function bartBoard(sys) {
  const spot = new Map(sys.stations.map((s, i) => [s[3], i])), lines = sys.routes.map(r => r[0].toUpperCase());
  const seen = new Map(), hidden = new Map(); // run key -> what is known of the train; pattern/profile/stop -> { votes: run key -> window, at }

  // The second most windows agree on, or the middle of the stretch they agree on.
  function settle(h, first) {
    if (h.at !== null) return h.at;
    let best = -1, from = 0, to = 0;
    for (let c = -40; c <= 160; c++) {
      let n = c >= (first ? -20 : 30) && c < 90 ? .9 : 0;
      for (const [lo, hi, w] of h.votes.values()) if (lo <= c && c <= hi) n += w;
      if (n > best + 1e-9) { best = n; from = to = c; } else if (n > best - 1e-9 && to === c - 1) to = c;
    }
    return h.at = (from + to) / 2;
  }

  function match(json, tb) {
    const runs = runsOn(sys, tb).filter(r => r.end > tb - 7200 && r.start < tb + 9000), found = [];
    for (const st of json.root.station || []) {
      const i = spot.get(st.abbr), pairs = [], here = []; if (i === undefined) continue;
      for (const e of st.etd || []) for (const x of e.estimate || []) {
        const wait = +x.minutes, mins = Number.isFinite(wait) ? wait : 0, late = +x.delay || 0, end = spot.get(SAME[e.abbreviation] || e.abbreviation), id = here.length;
        const lo = tb + mins * 60 - (Number.isFinite(wait) ? 31 : 10), hi = tb + mins * 60 + (Number.isFinite(wait) ? 31 : 75);
        here.push({ x, late, lo, hi });
        for (const r of runs) {
          if (lines[r.pat.route] !== `${x.color}-${x.direction?.[0]}`) continue;
          const k = r.pat.stops.indexOf(i); if (k < 0 || k === r.D.length - 1) continue;
          const T = r.base + r.prof[2 * k + 1], off = Math.abs((lo + hi) / 2 - late - T - 60);
          if (off < 240) pairs.push([off + (r.pat.stops.indexOf(end, k) < 0 ? 60 : 0), id, r, k, T]);
        }
      }
      const taken = new Set();
      for (const [, id, r, k, T] of pairs.sort((a, b) => a[0] - b[0])) if (!taken.has(id) && !taken.has(r)) { taken.add(id).add(r); found.push({ ...here[id], r, k, T }); }
    }
    return found;
  }

  function learn({ r, k, T, late, lo, hi }, tb) {
    const me = seen.get(r.key), old = me.stops.get(k);
    if (old) { // the same train as last time: move its window by any change in the exact delay, then narrow it
      const by = late >= 60 && old.late >= 60 ? late - old.late : 0, a = Math.max(lo, old.lo + by), b = Math.min(hi, old.hi + by);
      if (a <= b) { lo = a; hi = b; }
    }
    me.stops.set(k, { T, late, lo, hi, heard: tb, guess: old?.guess || 0 });
    const key = `${r.trip[2]}/${r.trip[3]}/${k}`, h = hidden.get(key) || { votes: new Map(), at: null }, z = late >= 60 ? late : 0, v = h.votes.get(r.key);
    const near = !z && lo < tb + 300; // a train about to call is often half a minute late without the board saying so
    if (near && v) return;
    let a = lo - T - z, b = hi - T - z; if (v && Math.max(a, v[0]) <= Math.min(b, v[1])) { a = Math.max(a, v[0]); b = Math.min(b, v[1]); }
    h.votes.set(r.key, [a, b, z ? 1.5 : near ? .4 : 1]); h.at = null; hidden.set(key, h);
    if (h.votes.size > 40) h.votes.delete(h.votes.keys().next().value);
  }

  function report(me, tb) {
    const { run } = me, ks = [...me.stops.keys()].sort((a, b) => a - b), n = run.D.length, ahead = ks.find(k => me.stops.get(k).heard === tb), stops = []; let least = 0;
    for (const k of ks.reverse()) {
      const s = me.stops.get(k), t = s.T + settle(hidden.get(`${run.trip[2]}/${run.trip[3]}/${k}`), !k);
      // A train between stations usually makes up its last half minute at the next stop, so an unstated delay is most likely there.
      if (s.heard === tb) s.guess = s.late >= 60 ? s.late : clamp(clamp(k === ahead ? 30 : 0, s.lo - t, s.hi - t), least, 60);
      const late = s.guess, dep = clamp(t + late, s.lo, s.hi);
      least = s.late >= 60 ? 0 : late;
      const name = sys.stations[run.pat.stops[k]][3] + lines[run.pat.route].slice(-2);
      stops.unshift(k ? { k, arr: dep - (STAND[name] || 18), dep, late } : { k, dep, late });
    }
    const end = stops[stops.length - 1];
    stops.push({ k: n - 1, arr: run.base + run.prof[2 * n - 2] + 45 + end.late, late: end.late });
    return { stops, date: run.ymd, cars: me.cars };
  }

  return function read(json, now) {
    const tb = boardTime(json.root); if (Math.abs(now - tb) > 300) throw Error('old');
    const found = match(json, tb), called = new Set();
    for (const f of found) {
      const key = f.r.key; if (!seen.has(key)) seen.set(key, { run: f.r, stops: new Map() });
      const me = seen.get(key); me.run = f.r;
      if (f.x.cancelflag === '1') { if (!called.has(key)) me.cancelled = true; me.heard = tb; continue; }
      me.cancelled = false; me.heard = tb; called.add(key); me.cars = +f.x.length || undefined; learn(f, tb);
    }
    const trips = new Map();
    for (const [key, me] of seen) {
      if (me.cancelled && me.heard > tb - 1800) { trips.set(me.run.trip[0], { cancelled: true, date: me.run.ymd, stops: [] }); continue; }
      const rep = me.stops.size && report(me, tb), end = rep && rep.stops[rep.stops.length - 1], ahead = rep && rep.stops.some(s => s !== end && s.dep > tb + 60);
      // The board says nothing about the last stretch, so silence is normal there; anywhere else it is forgiven for four minutes.
      if (!rep || end.arr < tb - 300 || me.heard < tb - (ahead || !found.length ? 240 : 1200)) { seen.delete(key); continue; }
      trips.set(me.run.trip[0], rep);
    }
    return { time: tb, trips };
  };
}

// ---- GTFS-realtime, the format of BART's trip feed and 511's vehicles ------------------------------------------

/** One protobuf message as { field number: [values] }. Whole numbers are Numbers (signed); text and nested messages are bytes. */
function fields(b) {
  const o = {}, v = new DataView(b.buffer, b.byteOffset, b.byteLength); let i = 0;
  const varint = () => { let r = 0n, s = 0n, c; do { c = b[i++]; if (c === undefined) throw Error('cut short'); r |= BigInt(c & 127) << s; s += 7n; } while (c & 128); return Number(BigInt.asIntN(64, r)); };
  while (i < b.length) {
    const k = varint(), f = k >> 3, w = k & 7; let x;
    if (w === 0) x = varint();
    else if (w === 1) { x = v.getFloat64(i, true); i += 8; }
    else if (w === 5) { x = v.getFloat32(i, true); i += 4; }
    else if (w === 2) { const n = varint(); if (i + n > b.length) throw Error('cut short'); x = b.subarray(i, i + n); i += n; }
    else throw Error('not a GTFS-realtime message');
    (o[f] ||= []).push(x);
  }
  return o;
}

/** { time, updates: [{ trip, date, cancelled, stops }], vehicles: [{ id, agency, trip, route, date, at, bearing, time }] } */
export function parse(bytes) {
  const text = a => a ? new TextDecoder().decode(a[0]) : '', sub = a => a ? fields(a[0]) : {}, num = a => a?.[0];
  const m = fields(bytes), updates = [], vehicles = [], time = num(sub(m[1])[3]); if (!time) throw Error('empty');
  for (const e of (m[2] || []).map(fields)) {
    if (e[3]) {
      const u = fields(e[3][0]), t = sub(u[1]);
      updates.push({ trip: text(t[1]), date: text(t[3]), cancelled: num(t[4]) === 3, stops: (u[2] || []).map(fields).map(s => ({ id: text(s[4]), arr: num(sub(s[2])[2]), dep: num(sub(s[3])[2]), late: num(sub(s[2])[1]) ?? num(sub(s[3])[1]) })) });
    }
    if (e[4]) {
      const v = fields(e[4][0]), t = sub(v[1]), p = sub(v[2]), trip = text(t[1]), route = text(t[5]), id = text(e[1]) || text(sub(v[8])[1]); if (!p[1]) continue;
      vehicles.push({ id: text(sub(v[8])[1]) || id, agency: /^([A-Z][A-Z0-9]):/.exec(trip + ' ')?.[1] || /^([A-Z][A-Z0-9]):/.exec(route)?.[1] || /^([A-Z][A-Z0-9]):/.exec(id)?.[1] || '', trip: plain(trip), route: plain(route), date: text(t[3]), at: [num(p[2]), num(p[1])], bearing: num(p[3]), time: num(v[5]) || time });
    }
  }
  return { time, updates, vehicles };
}

/** BART's trip feed: predicted times for every train. */
export function tripFeed(sys, { time, updates }, now) {
  if (Math.abs(now - time) > 300) throw Error('old');
  const run = finder(sys, now), trips = new Map();
  for (const u of updates) {
    const r = run(u.trip); if (!r) continue;
    // The arrival given for the first station belongs to the train's trip before this one.
    const stops = u.stops.map(({ id, arr, dep, late }) => ({ k: r.pat.ids.indexOf(id), arr, dep, late })).filter(s => s.k >= 0).map(s => s.k || !s.dep ? s : { k: 0, dep: s.dep }).sort((a, b) => a.k - b.k);
    if (stops.length || u.cancelled) trips.set(r.trip[0], { stops, cancelled: u.cancelled, date: r.ymd });
  }
  return { time, trips: remember(sys, trips) };
}

// ---- Amtrak, Capitol Corridor, Gold Runner ---------------------------------------------------------------------

const AMTRAK = { SKN: 'Stockton', SKT: 'Stockton Cabral', ACA: 'Antioch-Pittsburg', LOD: 'Lodi' }; // stations the Gold Runner's timetable numbers its own way
const when = s => s ? Date.parse(s) / 1000 : NaN;

/** was: what the last answers said of each train, for the same railroad; kept by whoever asks. */
export function amtraker(sys, json, now, was = new Map()) {
  const spot = new Map(sys.stations.flatMap((s, i) => [[s[3], i], [s[0], i]])), trips = new Map(), near = new Map(), all = runsOn(sys, now), made = []; let newest = 0;
  for (const t of Object.values(json).flat()) {
    if (!t?.stations || t.provider !== 'Amtrak' || !t.updatedAt) continue; // never updated: only its timetable
    made.push(when(t.updatedAt) || 0);
    const calls = new Map(t.stations.map(s => [spot.get(AMTRAK[s.code] || s.code), s])); calls.delete(undefined);
    let run, k0, best = 14400; // the run of that number that was due at the same station at nearly the same moment: this settles which day's train it is
    for (const r of all) if (r.trip[1] === t.trainNum) for (let k = 0; k < r.D.length; k++) {
      const s = calls.get(r.pat.stops[k]); if (!s) continue;
      const d = Math.abs(when(k ? s.schArr || s.schDep : s.schDep) - r.base - r.prof[2 * k + (k ? 0 : 1)]); if (d < best) { best = d; run = r; k0 = k; }
      break;
    }
    // Some clocks in this data are off by whole hours (a time zone slip), always ahead.
    let time = when(t.lastValTS); if (time > now + 180) time -= Math.ceil((time - now - 180) / 3600) * 3600;
    if (!run || !(time > now - 900)) continue;
    newest = Math.max(newest, time);
    const stops = [], done = t.trainState === 'Completed', n = run.D.length, pd = run.pat.d, [off, d] = nearest(run.track, [t.lon, t.lat]), mps = (t.velocity || 0) * .447, id = run.key; let i = 0, way, there, end;
    run.pat.stops.forEach((st, k) => {
      const s = calls.get(st); if (!s) return;
      const arr = when(s.arr || s.dep), dep = when(s.dep || s.arr); if (!(arr || dep)) return;
      stops.push({ k, arr: k ? arr : undefined, dep }); if (s.status === 'Departed') i = k + 1;
    });
    if (done && stops.length) { // the stops after the last one it was heard of, if any, it never reached: they are over too
      i = n; for (const s of stops) { if (s.arr) s.arr = Math.min(s.arr, time); s.dep = Math.min(s.dep, time); }
      const { k, dep } = stops[stops.length - 1]; end = k; for (let j = k + 1; j < n; j++) stops.push({ k: j, arr: dep, dep });
    }
    const at = k => stops.find(s => s.k === k), old = was.get(id), same = old && Math.abs(old.d - d) < 350 && mps < 3; // same: it stood there before
    const since = same || old?.time === time ? old.since : time; was.set(id, { time, since, d }); const from = since < time - 100 ? Math.min(now, time + 300) + 250 : time; // from: until when it stands, if it does
    if (off < 800) {
      if (i < n - 1 && at(i) && d > pd[i] + 100 && mps > 3) { at(i).dep = Math.min(at(i).dep, time - (d - pd[i]) / mps); at(i).arr = Math.min(at(i).arr, at(i).dep - 30); i++; } // it has left, though the list does not say so yet
      const here = at(i), last = at(i - 1), left = pd[i] - d;
      if (here && Math.abs(left) < 500 && (mps < 3 || left > 0)) { // standing at the platform, or rolling up to it. Half of them leave within two minutes; one that has stood there for two reports stays until a report says otherwise
        if (i) here.arr = Math.min(here.arr, time); else if (t.trainState !== 'Predeparture') there = since; here.dep = Math.max(here.dep, from + 110);
      } else if (i > 0 && i < n && d >= pd[i - 1] - 500 && left > 200) {
        // Between two stations: it goes on at the speed it had (over 653 reports nothing foretold the next three minutes better), or, if it stood, sets off before long. What then remains goes by the timetable's pace, or Amtrak's own forecast where that can be true.
        const long = pd[i] - pd[i - 1], drive = run.prof[2 * i] - run.prof[2 * i - 1], f = Math.max(.001, (d - pd[i - 1]) / long), rest = (1 - f) * drive, fast = mps > 25 ? time + left / .85 / mps : Infinity;
        const pace = mps < .5 ? 14 : Math.max(8, .93 * mps), t1 = mps < .5 ? from + 60 : time, end = Math.max(time + 300, t1 + 60), d1 = Math.max(d, pd[i - 1]), d2 = Math.min(d1 + (end - t1) * pace, pd[i] - 50);
        const arr = Math.max(Math.min(here?.arr > time + .7 * rest && here.arr < time + 1.8 * rest + 120 ? here.arr : time + rest, fast), t1 + (d2 - d1) / pace + (pd[i] - d2) / long * drive / 1.2, left < 2500 ? time + left / Math.max(6, mps) : 0), t2 = Math.min(end, arr - 45); // close to a station it speeds up no more
        if (here) { here.arr = arr; here.dep = Math.max(here.dep, arr + 120); } else stops.push({ k: i, arr });
        const gone = last?.dep < time - 5 && d > pd[i - 1] + 100 ? last.dep : Math.min(time - f * (arr - time) / (1 - f), time - 5); if (last) { last.dep = gone; last.arr = Math.min(last.arr ?? gone, gone); } else stops.push({ k: i - 1, dep: gone });
        if (t2 > t1 + 10 && d2 >= d1) way = { k: i, t0: time, t1, d1, t2, d2: Math.min(d2, d1 + (t2 - t1) * Math.max(14, mps)) };
      }
    }
    if (!stops.length) continue;
    stops.sort((a, b) => a.k - b.k).forEach((s, m) => { // Amtrak's forecasts lag behind: from stop to stop it takes the timetable's time, or that of a train in a great hurry
      const b = stops[m - 1]; if (!(b?.k === s.k - 1 && s.k > i && b.dep && s.arr)) return;
      const arr = Math.max(s.arr, b.dep + Math.min(run.prof[2 * s.k] - run.prof[2 * s.k - 1], (pd[s.k] - pd[b.k]) / 27 + 30)); if (s.dep) s.dep = Math.max(s.dep, arr); s.arr = arr;
    });
    const away = Math.max((stops[0].dep || stops[0].arr) - now, now - (stops[stops.length - 1].arr || stops[stops.length - 1].dep), 0), no = run.trip[0];
    if (near.has(no) && near.get(no) <= away) continue; // the same train yesterday and today: the one on the map now
    near.set(no, away); trips.set(no, { stops, date: run.ymd, time, way, there, done, end });
  }
  // Amtraker renews its answer every three minutes and has it out within one more: the best time to ask again.
  const last = made.sort((a, b) => a - b)[made.length >> 1] + 60, ask = last + 180 * Math.ceil((now + 120 - last) / 180);
  return { time: newest || now, trips, ...(ask && { ask }) };
}

// ---- 511's vehicles: Caltrain, SMART, Muni, VTA, ferries -------------------------------------------------------

const AGENCY = { CT: 'caltrain', SA: 'smart', SF: 'muni', SC: 'vta', GF: 'ferry', GG: 'ferry', SB: 'ferry' };
const OWN = { smart: /^smart$/i, caltrain: /^(local|limited|express|south county)\b/i }; // their route names, for a feed that does not say whose vehicle it is
const lineKey = (sys, route) => sys.key === 'smart' ? 'smart' : sys.key === 'caltrain' ? (/^south county$/i.test(route) ? 'South County' : 'caltrain') : sys.key === 'vta' ? route.replace(/ Line$/i, '').replace(/^Ora?nge$/i, 'orange').toLowerCase() : route.replace(/-\d+$/, '').toUpperCase();

/** For each leg between two stops, the place on it nearest to q, as [metres off, metres along the track]. Leg by leg, because a line may pass the same water twice, out and back. */
function legs({ line, cum }, pd, q) {
  const out = Array.from({ length: pd.length - 1 }, () => [1e9, 0]), k = Math.cos(q[1] * RAD) * M; let first = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], bx = (b[0] - a[0]) * k, by = (b[1] - a[1]) * M, px = (q[0] - a[0]) * k, py = (q[1] - a[1]) * M, long = cum[i] - cum[i - 1] || 1, best = (px * bx + py * by) / (bx * bx + by * by || 1);
    while (first < out.length - 1 && pd[first + 1] <= cum[i - 1]) first++;
    for (let j = first; j < out.length && (j === first || pd[j] < cum[i]); j++) {
      const t = clamp(best, j ? clamp((pd[j] - cum[i - 1]) / long, 0, 1) : 0, j < out.length - 1 ? clamp((pd[j + 1] - cum[i - 1]) / long, 0, 1) : 1), off = Math.hypot(px - t * bx, py - t * by);
      if (off < out[j][0]) out[j] = [off, cum[i - 1] + t * long];
    }
  }
  return out;
}

/** Reads vehicles for one system, feed after feed. A vehicle whose trip is unknown goes to the run of its line and direction that it fits best, one vehicle to one run, or is left out. */
export function vehicles(sys) {
  let past = new Map(); // vehicle id -> { at, bearing, key: its run, late, end: it stands at its last stop }
  return function read(feed, now) {
    if (Math.abs(now - feed.time) > 300) throw Error('old');
    const run = finder(sys, now), trips = new Map(), left = [], kept = new Map(), used = new Set(), ferry = sys.key === 'ferry';
    const names = new Set(sys.routes.map((r, i) => lineKey(sys, line(sys, i).id)));
    const give = (v, r, { late, end }) => { used.add(r.key); Object.assign(kept.get(v.id), { key: r.key, late, end }); trips.set(r.trip[0], { late, time: v.time, date: r.ymd, stops: [] }); };
    /** If this vehicle were that run: { late: seconds behind the timetable, end: it is at its last stop }. null if it is not on its track, or (strict) faces the other way. */
    const fits = (v, r, strict) => {
      const pd = r.pat.d, n = pd.length - 1, due = i => r.base + r.prof[i], old = past.get(v.id), places = v.spots.get(r.pat) || v.spots.set(r.pat, legs(r.track, pd, v.at)).get(r.pat);
      const close = Math.min(...places.map(p => p[0])); let best = null, least = Infinity; if (close > (ferry ? 2500 : 120)) return null;
      places.forEach(([off, d], i) => {
        if (off > close + (ferry ? 800 : 30)) return;
        const w = along(r.track, d), right = v.bearing === undefined || w.n * Math.cos(v.bearing * RAD) + w.e * Math.sin(v.bearing * RAD) >= .3; if (strict && !right) return;
        const near = Math.min(150, (pd[i + 1] - pd[i]) / 4), s = d < pd[i] + near ? i : d > pd[i + 1] - near ? i + 1 : -1; let late;
        if (s < 0) late = v.time - due(2 * i + 1) - (d - pd[i]) / (pd[i + 1] - pd[i]) * (due(2 * i + 2) - due(2 * i + 1));
        else if (s === n) late = old?.end && old.key === r.key ? old.late : v.time - due(2 * n); // the minutes it stands there after its trip do not count
        else late = Math.max(0, v.time - due(2 * s + 1)) + (s ? Math.min(0, v.time - due(2 * s)) : 0); // at a stop it is late only once it should have left
        const score = Math.abs(late) + (right ? 0 : 240); if (score < least) { least = score; best = { late, end: s === n }; }
      });
      return best;
    };
    for (const raw of feed.vehicles) {
      if (raw.agency ? AGENCY[raw.agency] !== sys.key : !(OWN[sys.key] ? OWN[sys.key].test(raw.route) : names.has(lineKey(sys, raw.route))) && !run(raw.trip)) continue;
      if (raw.time < now - 300 || !raw.at[0]) continue;
      const old = past.get(raw.id), v = { ...raw, spots: new Map(), bearing: raw.bearing || (old && hav(old.at, raw.at) > 40 ? way(old.at, raw.at) : old?.bearing) }, r = v.trip && run(v.trip);
      kept.set(v.id, { at: v.at, bearing: v.bearing, key: old?.key });
      const fit = r && !used.has(r.key) && fits(v, r);
      if (fit && Math.abs(fit.late) < 5400) give(v, r, fit); else if (v.bearing !== undefined) left.push(v);
    }
    const byLine = new Map(); for (const r of runsOn(sys, now)) if (r.start < now + 300 && r.end > now - 1200) { const n = lineKey(sys, line(sys, r.pat.route).id); (byLine.get(n) || byLine.set(n, []).get(n)).push(r); }
    const pairs = [];
    for (const v of left) for (const r of byLine.get(lineKey(sys, v.route)) || []) if (!used.has(r.key)) { const fit = fits(v, r, true); if (fit?.late > -240 && fit.late < 1200) pairs.push([Math.abs(fit.late) * (kept.get(v.id).key === r.key ? .2 : 1), v, r, fit]); }
    const placed = new Set();
    for (const [, v, r, fit] of pairs.sort((a, b) => a[0] - b[0])) if (!placed.has(v) && !used.has(r.key)) { placed.add(v); give(v, r, fit); }
    past = kept;
    return { time: feed.time, trips };
  };
}
const way = (a, b) => (Math.atan2((b[0] - a[0]) * Math.cos(a[1] * RAD), b[1] - a[1]) / RAD + 360) % 360;

// ---- Asking, politely ------------------------------------------------------------------------------------------

/** The relay's address, however it was typed into settings.js: only the site counts, and it is https (but for one on your own computer). '' when there is none. */
export function site(typed) {
  const s = typed.trim(); if (!s) return '';
  try { const { hostname, host } = new URL(/^\w+:\/\//.test(s) ? s : 'https://' + s); return `http${hostname === 'localhost' ? '' : 's'}://${host}`; } catch { return ''; }
}

/**
 * Fetch live reports and keep every system's `live` up to date. now() is the real time, whatever moment the map shows.
 * Each job lists its ways to ask, best first. A way that fails rests for longer and longer (up to 15 minutes) and the next takes over;
 * when all fail, the last reports are used until they are too old, and then the timetable. told(t): what BART's clock says, before its board is read.
 */
export function liveFeeds({ systems, now, changed, told = () => {}, relay = RELAY, get = fetch, hidden = () => document.hidden }) {
  const on = new Set(), readers = new Map(), sysOf = key => [...systems.values()].find(s => s.key === key);
  const reader = (sys, name, make) => { const k = name + sys.key, r = readers.get(k); if (r?.sys === sys) return r.read; const read = make(sys); readers.set(k, { sys, read }); return read; };
  const ask = async (url, as) => {
    const r = await get(url, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', ...AbortSignal.timeout && { signal: AbortSignal.timeout(15000) } });
    if (!r.ok) throw Error('HTTP ' + r.status);
    return as === 'json' ? r.json() : parse(new Uint8Array(await r.arrayBuffer()));
  };
  const via = (source, every, read) => ({ source, every, read, fails: 0, rest: 0 }), base = site(relay);
  const jobs = [
    { keys: ['bart'], keep: 240, ways: [
      base && via('BART trips', 30, async ([sys]) => [[sys, tripFeed(sys, await ask(base + '/bart'), now())]]),
      via('BART', 30, async ([sys]) => { const json = await ask(`${BART}etd.aspx?cmd=etd&orig=ALL&key=${BART_KEY}&json=y`, 'json'); await told(boardTime(json.root)); return [[sys, reader(sys, 'board', bartBoard)(json, now())]]; }),
    ] },
    { keys: ['amtrak'], keep: 900, ways: [via('Amtraker', 180, async ([sys]) => { const json = await ask(AMTRAKER, 'json'); return [[sys, reader(sys, 'trains', s => { const was = new Map(); return (json, t) => amtraker(s, json, t, was); })(json, now())]]; })] },
    { keys: ['caltrain', 'smart', 'muni', 'vta', 'ferry'], keep: 300, ways: [base && via('511', 66, async list => {
      const feed = await ask(base + '/rest'); return list.map(sys => [sys, reader(sys, 'vehicles', vehicles)(feed, now())]);
    })] },
  ].map(j => ({ ...j, ways: j.ways.filter(Boolean), due: 0, asked: 0, busy: false }));
  let timer = null, before = 0;

  function set(sys, live) { if (!live && !sys.live) return; sys.live = live; apply(sys); changed(sys); }

  async function run(job) {
    const list = job.keys.filter(k => on.has(k)).map(sysOf).filter(Boolean); if (!list.length) return;
    job.busy = true; const start = job.asked = now();
    for (const w of job.ways) {
      if (w.rest > start) continue;
      try {
        const got = await w.read(list), { ask } = got[0]?.[1] || {}; w.fails = 0; job.due = ask ? ask + 20 * Math.random() : now() + w.every;
        if (timer !== null) for (const [sys, { time, trips }] of got) if (on.has(sys.key) && sysOf(sys.key) === sys) {
          // Up but empty while trains should be out: that says nothing about them.
          set(sys, trips.size || !out(runsOn(sys, now()), now()).length ? { time, source: w.source, trips } : null);
        }
        job.busy = false; return;
      } catch { w.rest = now() + Math.min(900, w.every * 2 ** ++w.fails); }
    }
    job.due = Math.min(...job.ways.map(w => w.rest)); job.busy = false;
  }

  function tick() {
    const t = now(); if (t < before - 5 || t > before + 120) for (const j of jobs) { j.due = 0; for (const w of j.ways) w.rest = 0; } before = t; // the clock was put right, or the computer slept
    for (const j of jobs) {
      for (const k of j.keys) {
        const sys = sysOf(k), live = sys?.live; if (!live) continue; if (t - live.time > j.keep) { set(sys, null); continue; }
        const old = [...live.trips].filter(([, r]) => t - r.time > j.keep); if (!old.length) continue; // a train that has gone silent while others still report
        for (const [id] of old) live.trips.delete(id); apply(sys); changed(sys);
      }
      if (!j.busy && j.ways.length && t >= j.due && !hidden()) run(j);
    }
  }

  return {
    relay: base,
    start() { if (timer === null) { timer = setInterval(tick, 1000); tick(); } },
    stop() { clearInterval(timer); timer = null; },
    want(key, wanted) {
      if (!wanted) { on.delete(key); return; }
      const j = jobs.find(j => j.keys.includes(key)); on.add(key);
      if (j && !sysOf(key)?.live && j.ways.some(w => !w.fails)) j.due = Math.min(j.due, j.asked + 20);
    },
    status(key) { const l = sysOf(key)?.live; return l ? { state: 'live', source: l.source, at: l.time } : { state: 'timetable', source: null, at: null }; },
  };
}
