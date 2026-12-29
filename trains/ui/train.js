// The card of one train: where it is going, how we know where it is, and its stops.
import { html } from './dom.js';
import { band, until, bare, truth, glyph, spoken } from './words.js';
import { next, where, over, comes } from '../lib/engine.js';
import { line, title, subtitle } from '../lib/look.js';
import { serviceDay, date } from '../lib/time.js';

const named = (run, k) => run.sys.stations[run.pat.stops[k]][0];

/** What the train is doing: { what, name, at }, at being the moment it gets there or leaves. */
export function doing(run, t) {
  const n = run.D.length, k = next(run, t), { on } = run.pat;
  if (run.cancelled) return { what: 'This train is', name: 'Canceled', at: null, k: 0 };
  if (t >= over(run)) return { ...on ? { what: 'Gone on to', name: on } : { what: 'Arrived', name: named(run, run.report?.end ?? n - 1) }, at: null, k: n - 1 };
  if (!k) return { what: 'Leaves', name: named(run, 0), at: run.D[0], k };
  const come = comes(run, k); return t >= come ? { what: 'Standing at', name: named(run, k), at: run.D[k], k, stands: true } : { what: 'Next stop', name: named(run, k), at: come, k };
}
const soon = (at, t) => { const { big, small } = until(at, t); return html`${big}${small && html`<small>${small}</small>`}`; };
export const bignum = (d, t) => d.at === null || d.stands ? '' : html`<div class="num${/M$/.test(until(d.at, t).small || '') ? ' clock' : ''}">${soon(d.at, t)}</div>`; // more than an hour away: a time of day, which needs more room

export const called = run => `${title(run)}, ${subtitle(run)}`;
export const inWords = (run, t, replay) => { const d = doing(run, t), { lead, rest } = truth(run, t, replay); return `${called(run)}. ${d.what} ${d.name}${d.at === null || d.stands ? '' : ' ' + spoken(d.at, t)}. ${lead} ${rest}`; };

/** out: it is on the map now, so one can ride along. today: what day it really is, '20261227'. */
export function trainCard(run, { t, replay, out, share, today }) {
  const { color } = line(run.sys, run.pat.route), d = doing(run, t), { lead, rest } = truth(run, t, replay), { cars } = run.report || {}, { on, noentry, noexit } = run.pat, last = run.D.length - 1, off = run.cancelled;
  const gone = i => !off && t >= (i < last || on ? run.D[i] : run.A[i]), only = i => noentry?.includes(i) ? 'only to get off' : noexit?.includes(i) ? 'only to get on' : '', at = i => bare(i ? run.A[i] : run.D[0]);
  return {
    style: band(color), name: title(run), sub: [subtitle(run), cars && `${cars} cars`, run.pat.from && `from ${run.pat.from}`, today && (replay || !out) && serviceDay(run.D[0]).ymd !== today && `on ${date(run.D[0])}`].filter(Boolean).join(', '),
    top: html`<div class="next"><div><small>${d.what}</small><div class="sign">${d.name}</div></div>${bignum(d, t)}</div>
      <p class="truth">${glyph(color, run.live)}<span><b>${lead}</b> ${rest}</span></p>`,
    main: html`<ol class="stops" data-roving>${run.pat.stops.map((s, i) => html`<li class="${gone(i) ? 'gone' : i === d.k && !off ? 'soon' : ''}"><button data-do="station" data-sys="${run.sys.key}" data-i="${s}" data-id="s${i}" tabindex="${i === d.k ? 0 : -1}"><span>${named(run, i)}${only(i) && html` <small>${only(i)}</small>`}</span><time>${off ? html`<s>${at(i)}</s>` : at(i)}</time></button></li>`)}
      ${on && html`<li class="on">Goes on to ${on}</li>`}<span class="here"${off ? html` hidden` : ''}>${glyph(color, run.live)}</span></ol>`,
    foot: (out || share) && html`${out && html`<button class="first" data-do="ride">Ride along</button><button data-do="zoom">Zoom to</button>`}${share && html`<button class="share" data-do="share">Share</button>`}`,
    extra: 0,
  };
}

/** Moves the little train along the list. Returns its height in the list, in pixels. */
export function along(ol, run, t) {
  const n = run.D.length, k = Math.min(next(run, t), n - 1), middle = i => { const li = ol.children[i]; return li.offsetTop + li.offsetHeight / 2; };
  const d = run.pat.d, f = k ? Math.min(1, (where(run, t) - d[k - 1]) / (d[k] - d[k - 1] || 1)) : 0, y = k ? middle(k - 1) + f * (middle(k) - middle(k - 1)) : middle(0);
  ol.style.setProperty('--at', y.toFixed(1) + 'px'); return y;
}
