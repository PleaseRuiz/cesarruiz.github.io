// The trip card: from, to and when; up to four ways to go; the chosen one step by step.
import { html, list } from './dom.js';
import { band, bare, span, lateness } from './words.js';
import { finder, stations } from './find.js';
import { plans } from '../lib/planner.js';
import { line, title } from '../lib/look.js';
import { clock, date, serviceDay, dayOf } from '../lib/time.js';

const two = n => String(n).padStart(2, '0');
const toField = t => { const { ymd } = serviceDay(t), [h, m, half] = clock(t).split(/[:\s]/); return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}T${two(h % 12 + (half === 'PM' ? 12 : 0))}:${m}`; };
const fromField = s => { const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(s); return m && dayOf(m[1] + m[2] + m[3]).zero + m[4] * 3600 + m[5] * 60; };
const nameOf = p => p.sys ? p.sys.stations[p.i][0] : p.name, same = (a, b) => a && b && a.sys === b.sys && a.i === b.i && !a.at;
const short = leg => { const l = line(leg.run.sys, leg.run.pat.route); return leg.run.sys.key === 'bart' ? l.id === 'Grey' ? 'Shuttle' : l.id : leg.run.sys.key === 'ferry' ? 'Ferry' : leg.run.sys.key === 'amtrak' || leg.run.sys.key === 'vta' ? l.id.replace(' Line', '') : leg.run.sys.key === 'caltrain' ? 'Caltrain' : leg.run.sys.key === 'muni' && l.kind === 'cable' ? 'Cable car' : l.id === 'smart' ? 'SMART' : l.id; };
const stop = (run, k) => run.sys.stations[run.pat.stops[k]][0], own = { bart: 'BART', muni: 'Muni', vta: 'VTA' };
/** What to look for when changing: the railroad, and for those that share a platform the train. */
const onto = run => run.sys.key === 'amtrak' ? line(run.sys, run.pat.route).name : run.sys.key === 'ferry' ? 'the ferry' : run.sys.look.name.split(' ')[0];
/** The trains of a trip in words: 'BART Yellow, then Muni N'. */
const via = j => j.legs.filter(l => l.kind === 'ride').map(l => { const s = short(l), k = own[l.run.sys.key]; return k && s.length < 7 && s !== 'Shuttle' ? `${k} ${s}` : s; }).join(', then ');

/**
 * systems() -> [sys]; now() -> { t, live, real }: the time on the map, whether it is now, and the real one; alerts() -> BART's notices; near() -> [lon, lat] | null: closer places first; recent() -> [place]: those opened last; here: 'Near me' option or null.
 * chosen(journey | null): draw it; changed(): the card has to be drawn again; typing(on): a field is open; keyed(): the keyboard was used last;
 * share: links to a trip can be given away.
 */
export function tripPlanner({ systems, now, alerts = () => [], near, recent, here, chosen, changed, typing, keyed, share }) {
  const ends = { from: null, to: null }; let when = 'now', at = 0, ways = null, pick = -1, asked = 0, fields = null, sheet = null; const lists = {};

  const planned = () => { const { t } = now(); return when === 'now' ? t : at; };
  const sign = j => j.legs.map(l => l.kind === 'ride' ? l.run.key : 'w').join();
  function plan(fresh = true) {
    if (!ends.from || !ends.to) { ways = null; pick = -1; chosen(null); return changed(); }
    const old = !fresh && ways?.[pick] && sign(ways[pick]); asked = now().t; ways = plans({ systems: systems(), from: ends.from, to: ends.to, at: planned(), by: when === 'by' });
    pick = ways.findIndex(j => sign(j) === old); if (pick < 0) pick = Math.max(0, ways.findIndex(j => j.best)); if (!ways.length) pick = -1;
    changed(); chosen(ways[pick] || null, fresh); // first the card, whose height says how much of the map is free
  }
  /** Puts into the fields what is planned. */
  function show() {
    if (!fields) return; for (const k of ['from', 'to']) fields[k].value = ends[k] ? nameOf(ends[k]) : '';
    fields.form.elements.when.value = when; fields.at.hidden = when === 'now'; if (when !== 'now') fields.at.value = toField(at);
  }
  function set(which, p) { ends[which] = p; const other = which === 'from' ? 'to' : 'from'; if (same(ends[other], p)) ends[other] = null; if (fields) ends[other] ? fields[which].blur() : lists[other].start(); show(); plan(); if (fields && ends[other] && keyed()) (sheet.querySelector('.ways .chosen button') || sheet.querySelector('h2')).focus({ preventScroll: true }); }

  /** The card's fixed part has just been put on the page: wire its fields up. */
  function wire(el) {
    sheet = el.parentElement; fields = { form: el.querySelector('form'), from: el.querySelector('#from'), to: el.querySelector('#to'), at: el.querySelector('#at') };
    for (const which of ['from', 'to']) lists[which] = finder({
      input: fields[which], list: el.querySelector(`#${which}-list`), opened: () => typing(true), closed() { typing(false); show(); },
      options(text) { const fresh = !text.trim() || text === (ends[which] && nameOf(ends[which])), go = r => set(which, { sys: r.sys, i: r.i }); return [fresh && here && { body: html`<i></i><span><b class="to">Near me</b><small>Where this phone or computer is</small></span>`, go: () => here(p => set(which, p)) }, ...stations(systems(), fresh ? '' : text, near(), go, 5, fresh ? { first: recent(), not: r => same(r, ends.from) || same(r, ends.to) } : { see: s => set(which, { at: s.at, name: s.name }), walk: true })].filter(Boolean); },
    });
    fields.form.addEventListener('change', e => {
      if (e.target.name === 'when') { if (when === 'now') at = Math.ceil(now().t / 300) * 300; when = e.target.value; show(); plan(); }
      else if (e.target === fields.at) { const v = fromField(fields.at.value); if (v) { at = v; plan(); } }
    });
    fields.at.addEventListener('blur', () => { if (!fields.at.value) show(); }); // emptied: the time the ways below are for comes back
    show(); setTimeout(() => { if (!ends.from) lists.from.start(); else if (!ends.to) lists.to.start(); });
  }

  const field = (id, label) => html`<label for="${id}">${label}</label><input id="${id}" type="text" placeholder="Station"><ul class="found" id="${id}-list" aria-label="${label}"></ul>`;
  const top = html`<form class="trip" onsubmit="return false"><div class="ends">${field('from', 'From')}${field('to', 'To')}<button type="button" data-do="swap">Swap</button></div>
    <div class="when"><fieldset><legend class="hidden">When</legend>${[['now', 'Leave now'], ['leave', 'Leave at'], ['by', 'Arrive by']].map(([v, s]) => html`<label><input type="radio" name="when" value="${v}" ${v === 'now' ? html`checked` : ''}><span>${s}</span></label>`)}</fieldset><input id="at" type="datetime-local" aria-label="Day and time, in California" hidden></div></form>`;

  function bar(j, from, to) { // all choices share one stretch of time, so an earlier or shorter one shows as such
    const x = t => (100 * (t - from) / (to - from)).toFixed(2), wide = (a, b) => (100 * (b - a) / (to - from)).toFixed(2);
    return html`<span class="bar" aria-hidden="true">${j.legs.map(l => l.kind === 'walk' ? html`<i class="foot" style="left:${x(l.dep)}%;width:${wide(l.dep, l.arr)}%"></i>`
      : html`<i style="left:${x(l.dep)}%;width:${wide(l.dep, l.arr)}%;${band(line(l.run.sys, l.run.pat.route).color)}">${(l.arr - l.dep) / (to - from) * 336 > short(l).length * 7.2 + 10 && short(l)}</i>`)}</span>`;
  }
  /** The notices that matter to a way: of trouble at places its trains pass, and of elevators where one gets on or off. */
  const warnings = j => {
    const parts = j.legs.filter(l => l.kind === 'ride' && l.run.sys.key === 'bart').map(({ run, from, to }) => run.pat.stops.slice(from, to + 1).map(s => run.sys.stations[s][3])); if (!parts.length) return [];
    return alerts().filter(a => a.kind === 'elevator' ? parts.some(p => a.stations.includes(p[0]) || a.stations.includes(p[p.length - 1])) : a.stations.length ? parts.some(p => p.some(id => a.stations.includes(id))) : a.kind === 'delay');
  };
  function steps(j) {
    const out = [];
    j.legs.forEach((l, n) => {
      const before = j.legs[n - 1];
      if (l.kind === 'walk') {
        const next = l.secs < 60 && before && j.legs[n + 1];
        out.push(html`${!before && html`<li class="end"><b>${l.from.name}</b><time>${bare(l.dep)}</time></li>`}<li class="walk">${next ? `Change to ${onto(next.run)}` : `Walk ${span(l.secs)}${l.metres > 160 ? `, ${(l.metres / 1609).toFixed(1)} miles` : ''}`}</li>${!j.legs[n + 1] && html`<li class="end"><b>${l.to.name}</b><time>${bare(l.arr)}</time></li>`}`);
        return;
      }
      const { run } = l, own = line(run.sys, run.pat.route), stops = l.to - l.from, stand = run.sys.key === 'bart' && /-(\d)$/.exec(run.pat.ids[l.from]);
      if (before?.kind === 'ride') out.push(html`<li class="walk">Change ${run.sys.key === 'ferry' ? 'boats' : 'trains'}, ${span(l.dep - before.arr)}</li>`);
      out.push(html`<li class="ride" style="${band(own.color)}"><b>${stop(run, l.from)}</b><time>${bare(l.dep)}</time></li>
        <li class="aboard" style="${band(own.color)}"><button data-do="run" data-key="${run.key}" data-id="${run.key}">${title(run)}</button><small>${[!['caltrain', 'ferry'].includes(run.sys.key) && !title(run).includes(own.name) && own.name, run.sys.key === 'caltrain' && `Train ${run.trip[1] || run.trip[0]}, ${own.name}`, stand && `platform ${stand[1]}`, `${stops} stop${stops > 1 ? 's' : ''}`].filter(Boolean).join(', ')}, ${run.live ? html`${now().live ? html`<b class="live">live</b>` : 'by the latest report'}, ${lateness(run, l.dep).toLowerCase()}` : 'by the timetable'}</small></li>
        <li class="off" style="${band(own.color)}"><b>${stop(run, l.to)}</b><time>${bare(l.arr)}</time></li>`);
    });
    return html`<ol class="steps">${out}</ol>`;
  }

  function choices() {
    const { live, real } = now(), today = serviceDay(real).ymd;
    if (!ways) return html`<p class="side">${ends.from || ends.to ? 'Choose the other end of the trip.' : 'Choose where the trip starts and ends.'}</p>`;
    if (!ways.length) return html`<p class="side">No way found to get there by rail or ferry in the next day.</p>`;
    if (!ways[0].legs.length) return html`<p class="side">You are already there.</p>`;
    const from = Math.min(...ways.map(j => j.dep)), to = Math.max(...ways.map(j => j.arr)), first = serviceDay(when === 'now' ? asked : at).ymd;
    return html`${when === 'now' && !live && html`<p class="side">Leaving at ${clock(asked)}${serviceDay(asked).ymd !== today && ` on ${date(asked)}`}, the time on the map.</p>`}<ol class="ways">${ways.map((j, n) => {
      const walk = j.walk >= 60 && `${span(j.walk)} on foot`, rides = j.legs.some(l => l.kind === 'ride'), day = serviceDay(j.dep).ymd !== first && date(j.dep), wrong = warnings(j), later = Math.abs(j.dep - real) > 10800;
      return html`<li class="${n === pick ? 'chosen' : ''}"><button data-do="way" data-n="${n}" data-id="way${n}" aria-expanded="${n === pick}"><span class="num">${bare(j.dep)} <small>to</small> ${clock(j.arr)}</span><span class="num long">${span(j.arr - j.dep)}</span>${bar(j, from, to)}
        <small>${[day, rides && via(j), rides ? j.changes ? `${j.changes} change${j.changes > 1 ? 's' : ''}` : 'no changes' : 'on foot', rides && walk, wrong.length && `${wrong.length} notice${wrong.length > 1 ? 's' : ''}`].filter(Boolean).join(', ').replace(/^./, c => c.toUpperCase())}</small></button>${n === pick && html`${wrong.length > 0 && html`<ul class="warn">${wrong.map(a => html`<li><b>${a.kind === 'elevator' ? 'Elevator' : 'Notice'}${later && ', right now'}</b><span>${a.title}</span></li>`)}</ul>`}${steps(j)}${share && ends.from.sys && ends.to.sys && html`<button class="share" data-do="share">Share this trip</button>`}`}</li>`;
    })}</ol>`;
  }

  return {
    ends, plan, wire, set,
    /** The card is left: no list stays open in it. */
    rest() { for (const l of Object.values(lists)) l.close(); },
    /** What was asked for, and to ask for it from outside. */
    get asked() { return { ...ends, when, at }; }, get name() { return `${nameOf(ends.from)} to ${nameOf(ends.to)}`; },
    start(q) { ends.from = q.from; ends.to = q.to; when = q.when; at = q.at; show(); plan(); },
    swap() { [ends.from, ends.to] = [ends.to, ends.from]; show(); plan(); },
    choose(n) { pick = n; changed(); chosen(ways[n]); },
    /** Every so often: look again, if time has moved on the map or a new report may have changed things. */
    look() { const { t, live } = now(); if (ways && (live || when === 'now') && (t - asked > 30 || t < asked)) plan(false); },
    get journey() { return ways?.[pick] || null; },
    words: () => !ways ? 'Plan a trip' : !ways.length ? 'No way found.' : !ways[0].legs.length ? 'You are already there.' : `${ways.length === 1 ? 'One way' : `${ways.length} ways`}. The best leaves at ${clock(ways[pick].dep)} and arrives at ${clock(ways[pick].arr)}${via(ways[pick]) && `, by ${via(ways[pick])}`}.`,
    card: () => ({ style: '--c:var(--sign-band);--on:var(--sign-ink)', name: 'Plan a trip', sub: '', top, main: choices(), foot: null, extra: 260 }),
  };
}
