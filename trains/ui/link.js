// Addresses that lead back to what a card shows: a station, one train on its day, a trip. Where somebody is never goes into one.
import { words } from '../lib/search.js';
import { serviceDay, dayOf, hour } from '../lib/time.js';

const slug = s => words(s).join('-'), two = n => String(n).padStart(2, '0');
const stamp = t => { const m = Math.round(hour(t) * 60); return `${serviceDay(t).ymd}-${two(Math.floor(m / 60))}${two(m % 60)}`; };

/** The place a name means. Two of one name are told apart by the railroad: 'santa-clara-vta'. */
function place(systems, name) { for (const sys of systems) { const i = sys.stations.findIndex(s => slug(s[0]) === name || `${slug(s[0])}-${sys.key}` === name); if (i >= 0) return { sys, i }; } return null; }
function named(systems, { sys, i }) { const name = slug(sys.stations[i][0]), p = place(systems, name); return p && p.sys === sys && p.i === i ? name : `${name}-${sys.key}`; }

/** c: a card: { kind: 'station', sys, i }, { kind: 'train', run } or { kind: 'trip', from, to, when, at }. '' if nothing leads back to it. */
export function write(c, systems) {
  if (c?.kind === 'station') return `#station-${named(systems, c)}`;
  if (c?.kind === 'train') { const [, sys, id, day] = /^([^/]+)\/(.+)\/(\d+)$/.exec(c.run.key); return `#train-${sys}-${encodeURIComponent(id).replace(/[!'()*]/g, x => '%' + x.charCodeAt(0).toString(16))}-${day}`; }
  if (c?.kind === 'trip' && c.from?.sys && c.to?.sys) return `#trip-${named(systems, c.from)}-to-${named(systems, c.to)}${c.when === 'now' ? '' : `-${c.when === 'by' ? 'arrive' : 'leave'}-${stamp(c.at)}`}`;
  return '';
}

/** The card an address leads to, a train by its key; null if it names nothing, or nothing that has been loaded. */
export function read(hash, systems) {
  try {
    let m = /^#station-([a-z0-9-]+)$/.exec(hash); if (m) { const p = place(systems, m[1]); return p && { kind: 'station', ...p }; }
    m = /^#train-([a-z]+)-(.+)-(\d{8})$/.exec(hash); if (m) return systems.some(s => s.key === m[1]) ? { kind: 'train', key: `${m[1]}/${decodeURIComponent(m[2])}/${m[3]}` } : null;
    m = /^#trip-([a-z0-9-]+?)-to-([a-z0-9-]+?)(?:-(leave|arrive)-(\d{8})-(\d\d)(\d\d))?$/.exec(hash); if (!m) return null;
    const from = place(systems, m[1]), to = place(systems, m[2]); return from && to && { kind: 'trip', from, to, when: { leave: 'leave', arrive: 'by' }[m[3]] || 'now', at: m[3] ? dayOf(m[4]).zero + m[5] * 3600 + m[6] * 60 : 0 };
  } catch { return null; } // cut off or mistyped
}
