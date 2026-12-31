// The one bar that is left while riding along.
import { html } from './dom.js';
import { band } from './words.js';
import { doing, bignum } from './train.js';
import { line, title, subtitle } from '../lib/look.js';
import { at, hav } from '../lib/geo.js';
import { where } from '../lib/engine.js';

/** when: what the map shows, if it is not now: ['5:31 PM', 'Dec 22, 60×'] */
export function rideBar(run, t, when) {
  const d = doing(run, t);
  return html`<div class="line" style="${band(line(run.sys, run.pat.route).color)}"><b>${title(run)}</b>${!title(run).startsWith(subtitle(run)) && html`<small>${subtitle(run)}</small>`}</div>
    <div class="to-come"><small>${d.what}</small><div class="sign">${d.name.replace('/', '/\u200b')}</div>${when && html`<small class="at">${when.filter(Boolean).map((s, n) => html`${n > 0 && ', '}<span>${s}</span>`)}</small>`}</div>${bignum(d, t)}<button data-do="alight" data-id="alight">Stop</button>`;
}

// Where the ride is worth it: a region (west, south, east, north), the railroad, and the line if it matters; 'day': only a fine sight in daylight.
const SCENIC = [
  ['amtrak', 'day', -122.4, 37.9, -122.05, 38.1], ['ferry', 'day', -122.6, 37.7, -122.2, 38.1], ['muni', /^P[HM]$/, -122.5, 37.7, -122.3, 37.9], ['bart', /Yellow/, -122.26, 37.8, -121.9, 38.05],
  ['bart', /Red|Yellow|Green|Blue/, -122.4, 37.79, -122.26, 37.82], ['caltrain', null, -122.45, 37.55, -122.35, 37.78], ['smart', 'day', -122.7, 37.93, -122.45, 38.3], ['muni', /^F$/, -122.5, 37.7, -122.3, 37.9],
];
const CITY = [-122.398, 37.79], OPEN = [['ferry', /./, 2500], ['caltrain', /./, 2500], ['muni', /^[TF]$/, 2500], ['muni', /^J$/, 4000], ['muni', /^N$/, 6500]]; // downtown San Francisco, and what runs toward it in the open, down to so many metres
/** Does it head for San Francisco's towers, near enough to see them and with a few minutes to go? s: where it is. */
function toCity(run, s, t) {
  const far = hav(s.p, CITY), { id } = line(run.sys, run.pat.route); if (far > 13000 || run.A[run.A.length - 1] - t < 240 || !OPEN.some(([key, ids, least]) => key === run.sys.key && ids.test(id) && far > least)) return false;
  const q = at(run.track, s.d + 900).p, way = b => [(b[0] - s.p[0]) * .79, b[1] - s.p[1]], [a, b] = [way(q), way(CITY)]; return (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b)) > .87;
}
/** A train that is out now, on its way through somewhere worth seeing, with at least eight minutes to go. The first one has the skyline ahead. last: not this one again. In the dark, only where there are lights. */
export function scenic(runs, t, last, dark) {
  const spot = r => { const d = where(r, t); return { p: at(r.track, d).p, d }; }; // where it is; the map draws trains far longer than life from above, and so not quite there
  const free = runs.filter(r => r !== last && t >= r.D[0]).map(r => [r, spot(r)]), any = l => l[Math.floor(Math.random() * l.length)], city = free.filter(([r, s]) => toCity(r, s, t)).map(x => x[0]); if (city.length && !last) return any(any(['ferry', 'caltrain', 'muni'].map(key => city.filter(r => r.sys.key === key)).filter(l => l.length)));
  const long = free.filter(([r]) => r.A[r.A.length - 1] - t >= 480), fit = SCENIC.filter(s => !dark || s[1] !== 'day').map(([key, id, w, s, e, n]) => long.filter(([r, { p }]) => r.sys.key === key && !(id?.test && !id.test(line(r.sys, r.pat.route).id)) && p[0] > w && p[0] < e && p[1] > s && p[1] < n).map(x => x[0])).concat([city]).filter(l => l.length);
  return fit.length ? any(any(fit)) : any(runs.filter(r => r !== last && r.A[r.A.length - 1] - t > 300)) || (runs.includes(last) ? last : null); // late at night there may be only that one
}
