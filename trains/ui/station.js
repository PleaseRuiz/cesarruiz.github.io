// The card of one place: every railroad that calls there and what leaves next.
import { html, list } from './dom.js';
import { band, until, bare, lateness, lent } from './words.js';
import { departures } from '../lib/engine.js';
import { line } from '../lib/look.js';
import { at } from '../lib/geo.js';
import { serviceDay, dayOf, back, clock, hour } from '../lib/time.js';

/** The lines that call at a station, in a few words: 'BART Red and Yellow lines', 'Muni J and N'. */
export function calls(sys, i) {
  const lines = new Map(); for (const p of sys.patterns) if (p.stops.includes(i)) { const l = line(sys, p.route); if (!/^Event/.test(l.id)) lines.set(l.id, l); }
  const all = [...lines.values()], ids = all.map(l => l.id.replace(/ Line$/, '')).sort();
  if (sys.key === 'bart') { const c = ids.filter(x => x !== 'Grey'); return [c.length && `BART ${list(c)} line${c.length > 1 ? 's' : ''}`, ids.includes('Grey') && 'airport shuttle'].filter(Boolean).join(', '); }
  if (sys.key === 'vta') return `VTA ${list(ids)}${ids.every(x => !/Trolley/.test(x)) ? ` line${ids.length > 1 ? 's' : ''}` : ''}`;
  if (sys.key === 'muni') { const trams = all.filter(l => l.kind !== 'cable').map(l => l.id).sort(), cable = all.filter(l => l.kind === 'cable'); return [trams.length && `Muni ${list(trams)}`, cable.length && (cable.length > 1 ? 'cable cars' : cable[0].name)].filter(Boolean).join(', '); }
  if (sys.key === 'amtrak') return list(ids);
  return sys.key === 'ferry' ? 'Ferries' : sys.look.name;
}

const end = run => run.pat.on || run.pat.to;
/** Everything that leaves in the coming day; late in the evening that includes tomorrow's first trains. */
function leaving(sys, i, t) {
  const all = departures(sys, i, t, 400), dawn = dayOf(back(serviceDay(t).ymd, -1)).zero; if (dawn - t > 21600 && all.length) return all;
  const known = new Set(all.map(d => d.run.key)); return [...all, ...departures(sys, i, dawn, 400, t + 86400 - dawn).filter(d => !known.has(d.run.key))].sort((a, b) => a.dep - b.dep);
}

/** Rows of a departure board, in groups by direction: [{ toward, rows: [{ line, to, platform, trains: [departure] }] }]. */
export function board(sys, i, t) {
  const rows = new Map();
  for (const d of leaving(sys, i, t)) {
    const { run, k } = d, l = line(sys, run.pat.route), key = `${l.id}/${l.name}/${end(run)}`; let row = rows.get(key);
    if (!row) {
      const m = Math.min(run.pat.d[k], run.track.len - 400), p = at(run.track, m).p, q = at(run.track, m + 400).p, stand = sys.key === 'bart' && /-(\d)$/.exec(run.pat.ids[k]);
      rows.set(key, row = { key, line: l, to: end(run), platform: stand && stand[1], way: [(q[0] - p[0]) * .79, q[1] - p[1]], after: run.pat.stops.slice(k + 1), trains: [] });
    }
    if (row.trains.length < 3) row.trains.push(d);
  }
  const first = Math.min(...[...rows.values()].map(r => r.trains[0].dep)), groups = [];
  for (const row of rows.values()) if (row.trains[0].dep < Math.max(t, first) + 9000) { // a train of tonight would only be in the way this morning
    const g = sys.key === 'ferry' ? groups[0] : groups.find(g => g.way[0] * row.way[0] + g.way[1] * row.way[1] > 0);
    g ? g.rows.push(row) : groups.push({ way: row.way, rows: [row] });
  }
  if (groups.length > 1) for (const g of groups) g.toward = toward(sys, g.rows);
  return groups;
}

/** One or two well-known places that between them lie ahead on every row. */
function toward(sys, rows) {
  const ahead = rows.map(r => [...r.after.filter(s => sys.stations[s][4] === 0).map(s => sys.stations[s][0]), r.to]), names = []; let left = ahead;
  while (left.length && names.length < 2) {
    const n = new Map(); for (const a of left) for (const [j, s] of a.entries()) { const v = n.get(s) || [0, 0]; n.set(s, [v[0] + 1, Math.max(v[1], j)]); }
    const [best] = [...n].reduce((a, b) => b[1][0] > a[1][0] || (b[1][0] === a[1][0] && b[1][1] > a[1][1]) ? b : a); names.push(best); left = left.filter(a => !a.includes(best));
  }
  return list(names);
}

function row(sys, r, t, i, replay) {
  const [first, ...more] = r.trains, { run, dep } = first, { big, small } = until(dep, t), mins = small === 'min' || big === 'now', later = serviceDay(dep).ymd !== serviceDay(t).ymd && dep - t > 10800;
  const rest = more.filter(d => d.run.ymd <= run.ymd || d.dep - dep < 10800), h = hour(dep); // the first ones of the morning do not follow the last one of the night
  const late = run.live && lateness(run, t) !== 'On time' && lateness(run, t), word = run.live ? replay ? late : html`<b class="live">live</b>${late && `, ${late}`}` : sys.live && !replay ? 'timetable' : '';
  const then = rest.map(d => mins && d.dep - t < 3570 ? String(Math.round((d.dep - t) / 60)) : bare(d.dep)), unit = mins && rest.length && rest[rest.length - 1].dep - t < 3570;
  return html`<li style="${band(r.line.color)}"><button data-do="run" data-key="${run.key}" data-id="${i}${r.key}"><i></i><span><b class="to">${r.to}</b><small>${[r.line.name, r.platform && `platform ${r.platform}`].filter(Boolean).join(', ')}${word && ', '}${word}</small></span>
    <span class="num">${big}${small && html` <small>${small}</small>`}<small class="then">${later ? 'tomorrow' : rest.length ? `then ${then.join(', ')}${unit ? ' min' : ''}` : `last one ${h < 4 || h >= 17 ? 'tonight' : 'today'}`}</small></span></button></li>`;
}

/** How the board of a railroad knows, when its rows do not say so themselves: '' while they do. */
function basis(sys, i, t, replay) {
  const { ymd } = serviceDay(t), own = new Set(sys.patterns.filter(p => p.stops.includes(i)).map(p => sys.routes[p.route][4])), odd = [...own].map(n => [n, lent(sys, n, ymd)]).filter(x => x[1]);
  if (sys.live) return replay ? 'timetable and latest reports' : ''; if (!odd.length) return 'by the timetable';
  return odd.length < own.size ? `${sys.look.parts[odd[0][0]]}: ${odd[0][1].short}` : odd[0][1].short;
}

/** place: { sys, i, others: [{ sys, i }] }; alerts: the notices about it; replay: the map shows another time than now. */
export function stationCard({ sys, i, others }, { t, alerts, replay, share }) {
  const all = [{ sys, i }, ...others], parts = all.map(p => ({ ...p, groups: board(p.sys, p.i, t) }));
  return {
    style: '--c:var(--sign-band);--on:var(--sign-ink)', name: sys.stations[i][0], sub: [...new Set(all.map(p => calls(p.sys, p.i)))].filter(Boolean).join('; '),
    top: alerts.length > 0 && html`<ul class="warn">${alerts.map(a => html`<li><b>${a.kind === 'elevator' ? 'Elevator' : 'Notice'}${replay && ', right now'}</b><span>${a.kind === 'elevator' ? a.text || a.title : a.title}</span></li>`)}</ul>`,
    main: parts.map((p, n) => html`${(parts.length > 1 || basis(p.sys, p.i, t, replay)) && html`<h3 class="who">${p.sys.key === 'amtrak' ? 'Amtrak, Capitol Corridor' : p.sys.look.name}<small>${basis(p.sys, p.i, t, replay)}</small></h3>`}
      ${p.groups.length ? p.groups.map(g => html`${g.toward && html`<h4 class="side">Toward ${g.toward}</h4>`}<ul class="board">${g.rows.map(r => row(p.sys, r, t, n, replay))}</ul>`) : html`<p class="side">Nothing leaves here in the next day.</p>`}`),
    foot: html`<button class="first" data-do="from" data-sys="${sys.key}" data-i="${i}">Trip from here</button><button data-do="to" data-sys="${sys.key}" data-i="${i}">Trip to here</button>${share && html`<button class="share" data-do="share">Share</button>`}`,
    extra: 240,
  };
}
export const stationWords = ({ sys, i, others }, t) => { const d = departures(sys, i, t, 1)[0]; return `${sys.stations[i][0]}, ${[{ sys, i }, ...others].map(p => calls(p.sys, p.i)).join(', ')}.${d ? ` Next: ${end(d.run)}, ${clock(d.dep)}.` : ''}`; };
