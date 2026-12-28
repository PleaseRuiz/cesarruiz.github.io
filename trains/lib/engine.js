// Which trains are out, where each one is, and when it calls at each station. No page, no map: plain data in, plain data out.
import { serviceDay, dayOf, back } from './time.js';
import { measure } from './geo.js';

/** A railroad ready for use: one file from data/, joined to its entry in SYSTEMS (look.js). */
export function system(look, json) {
  return { ...json, key: look.key, look, tracks: json.shapes.map(measure), live: null, days: new Map() };
}

/** For each part of a railroad's data, the days that have trains of their own: holidays, big games. */
function special(sys) {
  if (sys.special) return sys.special;
  const pairs = new Set(sys.trips.map(t => t[5] + ' ' + sys.routes[sys.patterns[t[2]].route][4])), out = sys.until.map(() => new Set());
  for (const p of pairs) { const [s, part] = p.split(' '), { add, cut } = sys.services[s]; for (const ymd of [...add, ...cut]) out[part].add(ymd); }
  return sys.special = out;
}
/** The day whose trains run on ymd: that day itself, or past the end of the timetable the last ordinary one of the same weekday. */
function stand(ymd, end, odd) {
  if (ymd <= end) return ymd;
  while (ymd > end) ymd = back(ymd, 7);
  let y = ymd; for (let i = 0; i < 8 && odd.has(y); i++) y = back(y, 7);
  return odd.has(y) ? ymd : y; // where every day is listed one by one, none is ordinary
}

// Every trip of one service day.
function dayRuns(sys, day) {
  const kept = sys.days.get(day.ymd); if (kept) { sys.days.delete(day.ymd); sys.days.set(day.ymd, kept); return kept; } // to the end of the line: the day unused longest goes first
  const out = [], dates = sys.until.map((end, part) => stand(day.ymd, end, special(sys)[part]));
  const runs = new Set(), svc = {};
  for (const trip of sys.trips) {
    const pat = sys.patterns[trip[2]], ymd = dates[sys.routes[pat.route][4]], k = trip[5] + ymd;
    if (svc[k] === undefined) { const s = sys.services[trip[5]]; svc[k] = !s.cut.includes(ymd) && (s.add.includes(ymd) || (s.days[day.dow] === '1' && s.start <= ymd && ymd <= s.end)); }
    if (!svc[k]) continue;
    const prof = sys.profiles[trip[3]], base = day.zero + trip[4];
    out.push(plan({ sys, trip, key: `${sys.key}/${trip[0]}/${day.ymd}`, ymd: day.ymd, pat, base, prof, track: sys.tracks[pat.shape], start: base + prof[1], end: base + prof[prof.length - 2] }));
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

/** True once any part of a railroad's timetable has run out on the day of t. */
export const stale = (sys, t) => { const { ymd } = serviceDay(t); return sys.until.some(end => ymd > end); };

/** The runs to draw at time t: from a minute before leaving until 40 seconds after the last arrival. */
export const out = (runs, t) => runs.filter(r => !r.cancelled && r.D[0] - 60 < t && t < r.A[r.A.length - 1] + 40);

/**
 * Work a live report into a run. Sets A and D (arrival and departure at each stop, in seconds since 1970), live, late (seconds) and cancelled.
 * report: { late, stops: [{ id, arr, dep, late }], time, cancelled, date }, every part optional: late is the whole train's, stops say it more exactly. No report: plain timetable.
 */
export function plan(run, report) {
  const { pat, prof, base } = run, n = pat.d.length, A = run.A ||= new Float64Array(n), D = run.D ||= new Float64Array(n);
  for (let i = 0; i < n; i++) { A[i] = base + prof[2 * i]; D[i] = base + prof[2 * i + 1]; }
  run.live = false; run.late = 0; run.cancelled = false; run.report = null;
  if (!report || (report.date && report.date !== run.ymd)) return run;
  if (report.cancelled) { run.cancelled = true; run.report = report; return run; }
  const late = Array(n), gone = Array(n), most = report.date ? 28800 : 7200; // hours late is believed only of a report that names its day
  if (report.late > -7200 && report.late < most) late.fill(report.late);
  for (const s of report.stops || []) {
    const i = s.k ?? pat.ids.indexOf(s.id); if (!(i >= 0 && i < n)) continue;
    const l = s.arr ? s.arr - A[i] : s.dep ? s.dep - D[i] : s.late;
    if (l > -7200 && l < most) late[i] = l;
    if (s.arr && s.dep && s.dep - D[i] > -7200 && s.dep - D[i] < most) gone[i] = s.dep - D[i]; // it may leave later than it came
  }
  let l = late.find(x => x !== undefined); if (l === undefined) return run;
  run.late = l; run.live = true; run.report = report;
  for (let i = 0; i < n; i++) { l = late[i] ?? l; A[i] += l; l = gone[i] ?? l; D[i] += l; if (i) A[i] = Math.max(A[i], D[i - 1] + 10); D[i] = Math.max(D[i], A[i]); }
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
  return told ?? (!i || (t >= A[i] && i < n - 1) ? D[i] - base - prof[2 * i + 1] : A[i] - base - prof[2 * i]);
}

/** Metres along the track at time t, easing out of and into stations. */
export function where(run, t) {
  const d = run.pat.d, n = d.length, { A, D } = run, i = next(run, t);
  if (!i) return d[0]; if (i === n || t >= A[i]) return d[Math.min(i, n - 1)];
  const T = A[i] - D[i - 1], x = (t - D[i - 1]) / T, e = Math.min(.25, 25 / T), v = 1 / (1 - e);
  const f = x < e ? v * x * x / (2 * e) : x > 1 - e ? 1 - v * (1 - x) ** 2 / (2 * e) : v * (x - e / 2);
  return d[i - 1] + f * (d[i] - d[i - 1]);
}

/** Metres a second at time t, by the timetable's own pace between stops. */
export const speed = (run, t) => (where(run, t + 1) - where(run, t - 1)) / 2;

/** The next n departures from a station: [{ run, k, dep, arr }], soonest first. Trains that end there are left out. */
export function departures(sys, station, t, n = 8, within = 86400) {
  const list = [];
  for (const run of runsOn(sys, t)) {
    if (run.cancelled) continue;
    for (let k = run.pat.stops.indexOf(station); k >= 0 && k < run.D.length - 1; k = run.pat.stops.indexOf(station, k + 1)) if (run.D[k] >= t && run.D[k] < t + within) list.push({ run, k, dep: run.D[k], arr: run.A[k] });
  }
  return list.sort((a, b) => a.dep - b.dep).slice(0, n);
}
