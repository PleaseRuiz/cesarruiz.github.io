// How the page puts things: minutes, lateness, where a position comes from, and the colors of a line's band.
import { html } from './dom.js';
import { lateAt, stale } from '../lib/engine.js';
import { clock, date, dayOf } from '../lib/time.js';

const INK = '#14282f', part = (hex, i) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
const light = hex => [.2126, .7152, .0722].reduce((s, w, i) => { const v = part(hex, i) / 255; return s + w * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); }, 0);
const contrast = (a, b) => { const x = light(a), y = light(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const bands = new Map();
/** A block of color with writing on it, as a style: white if it reads well, else ink; a color that suits neither is made a little deeper. */
export function band(color) {
  if (!bands.has(color)) {
    let c = color; while (contrast(c, '#ffffff') < 4.5 && contrast(c, INK) < 4.5) c = '#' + [0, 1, 2].map(i => Math.round(part(c, i) * .97).toString(16).padStart(2, '0')).join('');
    bands.set(color, `--c:${c};--on:${contrast(c, '#ffffff') >= 4.5 ? '#ffffff' : INK}`);
  }
  return bands.get(color);
}

/** Time until a moment: 'now', minutes up to an hour, then the clock. */
export function until(at, t) {
  const m = Math.round((at - t) / 60); if (m < 1) return { big: 'now', small: '' }; if (m < 60) return { big: String(m), small: 'min' };
  const [big, small] = clock(at).split(/\s/); return { big, small };
}
export const spoken = (at, t) => { const { big, small } = until(at, t); return big === 'now' ? 'now' : small === 'min' ? `in ${big} min` : `at ${big} ${small}`; };
export const bare = t => clock(t).replace(/\s[AP]M/, ''); // 8:42
export const span = secs => { const m = Math.max(1, Math.round(secs / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim(); };
/** 'just now', '40 seconds ago', '3 minutes ago' */
export const ago = secs => secs < 10 ? 'just now' : secs < 90 ? `${Math.round(secs / 10) * 10} seconds ago` : `${Math.round(secs / 60)} minutes ago`;

/** 'On time', '3 min late'. Under a minute and a half counts as on time. */
export const lateness = (run, t) => { const l = lateAt(run, t), m = Math.round(Math.abs(l) / 60); return Math.abs(l) < 90 ? 'On time' : `${m} min ${l > 0 ? 'late' : 'early'}`; };

/** The end of a timetable that has run out, as a date. */
export const ended = (sys, t) => stale(sys, t) && date(dayOf(sys.until.reduce((a, b) => a < b ? a : b)).zero + 43200);

const CALLED = { bart: 'BART', caltrain: 'Caltrain', smart: 'SMART', amtrak: 'this railroad', muni: 'Muni', vta: 'VTA', ferry: 'the ferries' };
/** One honest line about a train's position: { lead, rest }. */
export function truth(run, t, replay) {
  const { sys } = run, end = ended(sys, t);
  if (run.cancelled) return { lead: 'Canceled.', rest: 'The railroad has taken this train off.' };
  if (!run.live) return { lead: 'From the timetable.', rest: end ? `It ended on ${end}, so this repeats its last week.` : replay ? '' : sys.live ? 'No live report for this train.' : `No live reports for ${CALLED[sys.key]}.` };
  const { source, time } = sys.live || {}, heard = run.report?.time || time || 0;
  const rest = replay ? 'By the latest live report.' : source === 'BART' ? "Live from BART's departure board." : source === 'Amtraker' ? `Live from Amtraker, heard ${ago(Math.max(0, Date.now() / 1000 - heard))}.` : 'Live through 511.org.';
  return { lead: lateness(run, t) + '.', rest };
}

/** The little train of the panels, as the map draws it: a solid roof is a live report, a hollow one the timetable. */
export const glyph = (color, solid) => html`<svg class="glyph" viewBox="0 0 44 14" aria-hidden="true"><path d="M7 .8H36C41 .8 43.2 4 43.2 7S41 13.2 36 13.2H7C3 13.2 .8 11 .8 7S3 .8 7 .8Z" fill="${color}" stroke="var(--ink)" stroke-width="1.2"/>${!solid && html`<rect x="5" y="4.2" width="26" height="5.6" rx="2.6" fill="var(--paper)"/>`}<path d="M36 1.2C41 1.2 42.8 4 42.8 7S41 12.8 36 12.8Z" fill="var(--ink)"/></svg>`;
