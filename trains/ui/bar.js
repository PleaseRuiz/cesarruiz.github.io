// The one bar that is left while riding along.
import { html } from './dom.js';
import { band } from './words.js';
import { doing, bignum } from './train.js';
import { line, title, subtitle } from '../lib/look.js';

export function rideBar(run, t) {
  const d = doing(run, t);
  return html`<div class="line" style="${band(line(run.sys, run.pat.route).color)}"><b>${title(run)}</b><small>${subtitle(run)}</small></div>
    <div class="to-come"><small>${d.what}</small><div class="sign">${d.name}</div></div>${bignum(d, t)}<button data-do="alight" data-id="alight">Stop</button>`;
}

// Where the ride is worth it: a region (west, south, east, north), the railroad, and the line if it matters; 'day': only a fine sight in daylight.
const SCENIC = [
  ['amtrak', 'day', -122.4, 37.9, -122.05, 38.1], ['ferry', 'day', -122.6, 37.7, -122.2, 38.1], ['muni', /^P[HM]$/, -122.5, 37.7, -122.3, 37.9], ['bart', /Yellow/, -122.26, 37.8, -121.9, 38.05],
  ['bart', /Red|Yellow|Green|Blue/, -122.4, 37.79, -122.26, 37.82], ['caltrain', null, -122.45, 37.55, -122.35, 37.78], ['smart', 'day', -122.7, 37.93, -122.45, 38.3], ['muni', /^F$/, -122.5, 37.7, -122.3, 37.9],
];
/** A train that is out now, on its way through somewhere worth seeing, with at least eight minutes to go. last: not this one again. In the dark, only where there are lights. */
export function scenic(runs, spot, t, last, dark) {
  const fit = SCENIC.filter(s => !dark || s[1] !== 'day').map(([key, id, w, s, e, n]) => runs.filter(r => {
    if (r.sys.key !== key || r === last || r.A[r.A.length - 1] - t < 480 || t < r.D[0] || (id?.test && !id.test(line(r.sys, r.pat.route).id))) return false;
    const p = spot(r)?.p; return p && p[0] > w && p[0] < e && p[1] > s && p[1] < n;
  })).filter(l => l.length), any = l => l[Math.floor(Math.random() * l.length)];
  return fit.length ? any(any(fit)) : any(runs.filter(r => r !== last && r.A[r.A.length - 1] - t > 300)) || null;
}
