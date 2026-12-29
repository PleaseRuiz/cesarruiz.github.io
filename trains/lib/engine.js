// Which trains are out, where each one is, and when it calls at each station. No page, no map: plain data in, plain data out.
import { serviceDay, dayOf, back, days } from './time.js';
import { measure, straighten } from './geo.js';

/** A railroad ready for use: one file from data/, joined to its entry in SYSTEMS (look.js). */
export function system(look, json) {
  return { ...json, key: look.key, look, tracks: json.shapes.map(s => straighten(measure(s), { amtrak: 300, bart: 100, caltrain: 100, smart: 100 }[look.key])), live: null, days: new Map() };
}

const serves = (s, ymd, dow) => !s.cut.includes(ymd) && (s.add.includes(ymd) || (s.days[dow] === '1' && s.start <= ymd && ymd <= s.end));
/** For each part of a railroad's data: its first and last day, the days listed by date (holidays, big games), and how many trips each service has. */
function parts(sys) {
  if (sys.parts) return sys.parts;
  const out = sys.until.map(end => ({ from: end, end, odd: new Set(), trips: new Map() }));
  for (const t of sys.trips) { const { trips } = out[sys.routes[sys.patterns[t[2]].route][4]]; trips.set(t[5], (trips.get(t[5]) || 0) + 1); }
  for (const part of out) for (const id of part.trips.keys()) {
    const { start, add, cut } = sys.services[id]; for (const ymd of [...add, ...cut]) part.odd.add(ymd);
    for (const ymd of [start, ...add]) if (ymd !== '0' && ymd < part.from) part.from = ymd;
  }
  return sys.parts = out;
}
/** The day whose trains run on a day: that day itself, or, outside the days the timetable covers, the nearest ordinary one of the same weekday. */
function stand(sys, { ymd, dow }, { from, end, odd, trips }) {
  if (ymd >= from && ymd <= end) return ymd;
  const by = ymd > end ? 7 : -7, near = back(ymd, by * Math.ceil((by > 0 ? days(end, ymd) : days(ymd, from)) / 7)), weeks = Array.from({ length: 8 }, (_, i) => back(near, by * i)).filter(y => y >= from && y <= end);
  // Ordinary: about as many trains as on most of these eight, and if possible not a day listed by its date.
  const n = weeks.map(y => { let sum = 0; for (const [id, many] of trips) if (serves(sys.services[id], y, dow)) sum += many; return sum; }), usual = [...n].sort((a, b) => a - b)[n.length >> 1], ordinary = (_, i) => Math.abs(n[i] - usual) <= usual * .1;
  return weeks.find((y, i) => ordinary(y, i) && !odd.has(y)) || weeks.find(ordinary) || near;
}
/** Whether a day's trains are borrowed from another week, because the timetable of that part of the railroad ends before it ({ after: last day }) or starts later ({ before: first day }). */
export function borrowed(sys, part, ymd) { const { from, end } = parts(sys)[part]; return ymd > end ? { after: end } : ymd < from ? { before: from } : null; }

// Every trip of one service day.
function dayRuns(sys, day) {
  const kept = sys.days.get(day.ymd); if (kept) { sys.days.delete(day.ymd); sys.days.set(day.ymd, kept); return kept; } // to the end of the line: the day unused longest goes first
  const out = [], dates = parts(sys).map(part => stand(sys, day, part));
  const runs = new Set(), svc = {};
  for (const trip of sys.trips) {
    const pat = sys.patterns[trip[2]], ymd = dates[sys.routes[pat.route][4]], k = trip[5] + ymd;
    if (!(svc[k] ??= serves(sys.services[trip[5]], ymd, day.dow))) continue;
    const prof = sys.profiles[trip[3]], base = day.zero + trip[4];
    out.push(plan({ sys, trip, key: `${sys.key}/${trip[0]}/${day.ymd}`, ymd: day.ymd, pat, base, prof, track: sys.tracks[pat.shape], start: base + prof[1], end: base + prof[prof.length - (pat.on ? 1 : 2)] }));
  }
  if (sys.days.size > 5) sys.days.delete(sys.days.keys().next().value);
  sys.days.set(day.ymd, out);
  if (sys.live) for (const r of out) { const rep = reportFor(sys, r); if (rep) plan(r, rep); }
  return out;
}
const reportFor = (sys, r) => sys.live?.trips.get(r.trip[0]) || (r.trip[1] ? sys.live?.trips.get(r.trip[1]) : undefined);

/** Every run whose service day could matter at time t (the day before, for trains after midnight, and that day). */
export function runsOn(sys, t) {
  const today = serviceDay(t);
  return [...dayRuns(sys, dayOf(back(today.ymd, 1))), ...dayRuns(sys, today)];
}

/** When a run is over: at its last stop, or, for a train that goes on beyond the map, when it leaves the last one on it. */
export const over = run => (run.pat.on ? run.D : run.A)[run.D.length - 1];

/** The runs to draw at time t: from a minute before leaving until 40 seconds after they are over. */
export const starts = run => Math.min(run.D[0] - 60, run.report?.there ?? Infinity); // there: since when it was seen standing at its first stop
export const out = (runs, t) => runs.filter(r => !r.cancelled && starts(r) < t && t < over(r) + 40);

/**
 * Work a live report into a run. Sets A and D (arrival and departure at each stop, in seconds since 1970), live, late (seconds) and cancelled.
 * report: { late, stops: [{ id, arr, dep, late }], time, cancelled, date, way }, every part optional: late is the whole train's, stops say it more exactly. No report: plain timetable.
 * way: { k, t1, d1, t2, d2 }: on its way to stop k the train was seen at d1 metres at the time t1 and should be at d2 at t2.
 */
export function plan(run, report) {
  const { pat, prof, base } = run, n = pat.d.length, A = run.A ||= new Float64Array(n), D = run.D ||= new Float64Array(n);
  for (let i = 0; i < n; i++) { A[i] = base + prof[2 * i]; D[i] = base + prof[2 * i + 1]; }
  run.live = false; run.late = 0; run.cancelled = false; run.report = run.way = null;
  if (!report || (report.date && report.date !== run.ymd)) return run;
  if (report.cancelled) { run.cancelled = true; run.report = report; return run; }
  const late = Array(n), gone = Array(n), most = report.date ? 28800 : 7200, least = report.done ? -172800 : -7200; // hours late is believed only of a report that names its day, hours early only of a train that has ended its trip
  if (report.late > least && report.late < most) late.fill(report.late);
  for (const s of report.stops || []) {
    const i = s.k ?? pat.ids.indexOf(s.id); if (!(i >= 0 && i < n)) continue;
    const l = s.arr ? s.arr - A[i] : s.dep ? s.dep - D[i] : s.late;
    if (l > least && l < most) late[i] = l;
    if (s.arr && s.dep && s.dep - D[i] > least && s.dep - D[i] < most) gone[i] = s.dep - D[i]; // it may leave later than it came
  }
  let l = late.find(x => x !== undefined); if (l === undefined) return run;
  run.late = l; run.live = true; run.report = report;
  for (let i = 0; i < n; i++) { l = late[i] ?? l; A[i] += l; l = gone[i] ?? l; D[i] += l; if (i) A[i] = Math.max(A[i], D[i - 1] + 10); D[i] = Math.max(D[i], A[i]); }
  const w = report.way; if (w && w.k > 0 && w.k < n && D[w.k - 1] < (w.t0 ?? w.t1) && w.t1 < w.t2 && w.t2 < A[w.k] && pat.d[w.k - 1] <= w.d1 && w.d1 <= w.d2 && w.d2 <= pat.d[w.k]) run.way = w;
  return run;
}

/** Work a railroad's latest reports into all its runs. sys.live = { trips: Map(trip id or train number -> report) } or null. */
export function apply(sys) {
  for (const day of sys.days.values()) for (const r of day) { const rep = reportFor(sys, r); if (rep || r.live || r.cancelled) plan(r, rep); }
}

/** Index of the next stop at time t (the stop it stands at counts); the number of stops once it has finished. */
export function next(run, t) { let i = 0; while (i < run.D.length && t >= run.D[i]) i++; return i; }

/** Seconds behind the timetable at time t, at the stop it is heading for or standing at. BART's reports say it outright: its printed timetable hides the seconds. */
export function lateAt(run, t) {
  if (!run.live) return 0;
  const { A, D, base, prof, pat, report } = run, n = D.length, i = Math.min(next(run, t), n - 1), told = report.stops?.find(s => (s.k ?? pat.ids.indexOf(s.id)) === i)?.late;
  return told ?? (!i || (t >= A[i] && (i < n - 1 || pat.on)) ? D[i] - base - prof[2 * i + 1] : A[i] - base - prof[2 * i]);
}

/** Seconds a train stands where the timetable gives one time only, the one it leaves at. */
const STAY = { caltrain: 40, bart: 20, vta: 18, muni: 12 };
/** When it comes to a stand at stop i. The times people read stay those of the timetable; on the map it is in a little before it leaves, for at most a fifth of the way there. */
export function comes({ A, D, live, sys }, i) {
  const stay = live || !i || i === A.length - 1 ? 0 : STAY[sys.key] || 0; return D[i] - A[i] >= stay ? A[i] : Math.max(D[i] - stay, D[i - 1] + .8 * (A[i] - D[i - 1]));
}
/** Metres along the track at time t, easing out of and into stations. */
export function where(run, t) {
  const d = run.pat.d, n = d.length, { D, way: w } = run, i = next(run, t), up = START[run.sys.key] || 25;
  if (!i) return d[0]; if (i === n) return d[n - 1]; const a = comes(run, i); if (t >= a) return d[i];
  if (w?.k !== i) return leg(t, D[i - 1], d[i - 1], a, d[i], up, up);
  const t0 = w.t0 ?? w.t1; return t < w.t1 ? leg(Math.min(t, t0), D[i - 1], d[i - 1], t0, w.d1, up, 0) : t < w.t2 ? leg(t, w.t1, w.d1, w.t2, w.d2, 0, 0) : leg(t, w.t2, w.d2, a, d[i], 0, up);
}
/** Seconds to get up to speed and to brake: most trains here are electric and quick, Amtrak's are coaches behind a diesel. */
const START = { amtrak: 75 };
/** From d0 at the time t0 to d1 at t1, taking up seconds to get going and down seconds to stop. */
function leg(t, t0, d0, t1, d1, up, down) {
  const T = t1 - t0, x = (t - t0) / T, a = Math.min(.25, up / T), b = Math.min(.25, down / T), v = 1 / (1 - a / 2 - b / 2);
  return d0 + (d1 - d0) * (x < a ? v * x * x / (2 * a) : x > 1 - b ? 1 - v * (1 - x) ** 2 / (2 * b) : v * (x - a / 2));
}

/** Metres a second at time t, by the timetable's own pace between stops. */
export const speed = (run, t) => (where(run, t + 1) - where(run, t - 1)) / 2;

/** The next n departures from a station: [{ run, k, dep, arr }], soonest first. Trains that end there or let nobody on are left out. */
export function departures(sys, station, t, n = 8, within = 86400) {
  const list = [];
  for (const run of runsOn(sys, t)) {
    if (run.cancelled) continue; const { stops, on, noentry } = run.pat, last = run.D.length - (on ? 1 : 2);
    for (let k = stops.indexOf(station); k >= 0 && k <= last; k = stops.indexOf(station, k + 1)) if (run.D[k] >= t && run.D[k] < t + within && !noentry?.includes(k)) list.push({ run, k, dep: run.D[k], arr: run.A[k] });
  }
  return list.sort((a, b) => a.dep - b.dep).slice(0, n);
}
