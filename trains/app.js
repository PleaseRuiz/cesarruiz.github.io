// The page: loads the timetables, makes the map, and joins the panels, the trains, the live reports and the clock together.
import { system, runsOn, out } from './lib/engine.js';
import { SYSTEMS } from './lib/look.js';
import { mapClock, stamped } from './lib/clock.js';
import { clock as say12, date, serviceDay, dayOf } from './lib/time.js';
import { darkness } from './lib/sun.js';
import { at as along } from './lib/geo.js';
import { bundles } from './lib/bundles.js';
import { liveFeeds } from './lib/live.js';
import { serviceAlerts } from './lib/alerts.js';
import { search, words } from './lib/search.js';
import { makeScene } from './map/scene.js';
import { trainsLayer } from './map/trains.js';
import { landmarksLayer } from './map/landmarks.js';
import { rider } from './map/ride.js';
import { html, fill, say, mark } from './ui/dom.js';
import { finder, stations } from './ui/find.js';
import { legend } from './ui/plate.js';
import { dayStrip } from './ui/day.js';
import { cardFrame } from './ui/card.js';
import { trainCard, called, inWords, along as moveAlong } from './ui/train.js';
import { stationCard, stationWords } from './ui/station.js';
import { tripPlanner } from './ui/trip.js';
import { noticesCard } from './ui/notices.js';
import { rideBar, scenic } from './ui/bar.js';
import { about } from './ui/about.js';

const $ = id => document.getElementById(id), body = document.body, root = document.documentElement;
const roomy = matchMedia('(min-width: 701px) and (min-height: 481px)'), touch = matchMedia('(pointer: coarse)'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const framed = (() => { try { return self !== top; } catch { return true; } })();
const saved = (() => { try { return JSON.parse(localStorage.getItem('trains')) || {}; } catch { return {}; } })();
const save = () => { try { localStorage.setItem('trains', JSON.stringify({ off: [...off], look })); } catch { /* private window or preview: nothing is kept */ } };

const clock = mapClock(), systems = new Map(), off = new Set(saved.off || []), quiet = () => {};
const loaded = () => SYSTEMS.map(s => systems.get(s.key)).filter(Boolean), shown = () => loaded().filter(s => !off.has(s.key)), keysOn = () => new Set(SYSTEMS.map(s => s.key).filter(k => !off.has(k)));
let look = saved.look || 'sun', runs = [], counts = new Map(), told = new Set(), cards = [], due = 0, slow = false;

// Until the map is there, and if it never comes, the rest of the page talks to these.
let scene = { map: null, draw: quiet, show: quiet, mood: quiet, mark: quiet, see: quiet, home: quiet, hit: () => null }, trains = { set: quiet, frame: quiet, spot: () => null, hit: () => null, mood: quiet, quality: quiet }, sights = { mood: quiet, quality: quiet }, ride = { run: null, frame: quiet, stop: quiet };
let sides = { lines: [], side: () => 0 };
const bundle = { get lines() { return sides.lines; }, side: (run, d) => sides.side(run, d) };

// --- trains out now ------------------------------------------------------------------------------------------------------------
/** Works out again which trains are out at time t. */
function muster(t) {
  due = t + 15; const by = new Map(loaded().map(s => [s.key, out(runsOn(s, t), t)])); runs = shown().flatMap(s => by.get(s.key)); counts = new Map([...by].map(([k, l]) => [k, l.length])); told = new Set([...by].filter(([, l]) => l.some(r => r.live)).map(([k]) => k));
  trains.set(runs); const c = cards[cards.length - 1]; if (c?.kind === 'train') c.run = runBy(c.run.key) || c.run;
}
/** The run with this key: 'bart/1234567/20261224'. */
const runBy = key => runsOn(systems.get(key.split('/')[0]), dayOf(key.slice(key.lastIndexOf('/') + 1)).zero + 43200).find(r => r.key === key);

// --- the plate -----------------------------------------------------------------------------------------------------------------
let row = quiet;
function furnish() { row = legend($('lines'), touch.matches || !roomy.matches ? 44 : 36); plate(); }
function plate() {
  const t = clock.now(), n = runs.length, when = clock.live ? 'now' : `at ${say12(t)}${serviceDay(t).ymd === serviceDay(clock.real()).ymd ? '' : ', ' + date(t)}`;
  say($('out'), !counts.size ? 'Loading the timetables' : !roomy.matches && !body.classList.contains('open') ? `${n} out ${when.replace(/,.*/, '')}` : clock.live ? `${n} trains, trams and ferries out now` : `${n} out ${when}`);
  for (const { key } of SYSTEMS) row(key, !off.has(key), counts.has(key) ? counts.get(key) : '', !counts.has(key) ? lost.has(key) ? 'not loaded' : 'loading' : clock.live && feeds.status(key).state === 'live' ? 'live' : !clock.live && told.has(key) ? 'reported' : 'timetable');
  const list = notices.list(); for (const b of document.querySelectorAll('.notice')) { b.hidden = !list.length; say(b, list.length === 1 ? '1 notice' : `${list.length} notices`); }
  $('amtraker').hidden = off.has('amtrak'); say($('dock-time'), say12(t)); say($('dock-live'), clock.live ? 'Live' : clock.speed === 1 ? '' : clock.speed ? `${clock.speed}×` : 'Paused');
}
function toggle(key) {
  off.has(key) ? off.delete(key) : off.add(key); const on = !off.has(key); save(); feeds.want(key, on); scene.show(keysOn()); strip.show(shown()); muster(clock.now());
  const c = cards[cards.length - 1]; if (!on && c?.kind === 'train' && c.run.sys.key === key) shut(); tick();
}
/** One plain line at the top, for the few things that need saying. */
let hush = 0;
function word(text, secs = 9) { $('word').textContent = text; $('word').hidden = false; clearTimeout(hush); hush = setTimeout(() => { $('word').hidden = true; }, secs * 1000); }

// --- cards ---------------------------------------------------------------------------------------------------------------------
const card = cardFrame({ root: $('card'), wide: () => innerWidth > 700, still, sized: () => { root.style.setProperty('--sheet', card.height + 'px'); reveal(); } });
const nameOf = c => c.kind === 'train' ? 'the train' : c.kind === 'station' ? c.sys.stations[c.i][0] : c.kind === 'trip' ? 'the trip' : 'the notices';
/** What the shown card is about: a place on the map, or null. */
const subject = c => c?.kind === 'train' ? trains.spot(c.run)?.p : c?.kind === 'station' ? [c.sys.stations[c.i][1], c.sys.stations[c.i][2]] : null;
const nearby = (sys, i) => { const [r] = search(loaded(), sys.stations[i][0], { near: [sys.stations[i][1], sys.stations[i][2]], max: 20 }).filter(r => (r.sys === sys && r.i === i) || r.others.some(o => o.sys === sys && o.i === i)); return r ? [{ sys: r.sys, i: r.i }, ...r.others].filter(o => o.sys !== sys || o.i !== i) : []; };

const trip = tripPlanner({
  systems: loaded, now: () => ({ t: clock.now(), live: clock.live }), near: () => middle(), here: !framed && navigator.geolocation ? go => locate(p => go({ at: p, name: 'Where you are' })) : null,
  chosen(j, fresh) { scene.mark({ journey: j }); if (j && fresh) seeTrip(j); }, changed: () => { if (cards[cards.length - 1]?.kind === 'trip') draw(); }, typing: on => card.grow(on),
});
function draw(how = {}) {
  const c = cards[cards.length - 1]; if (!c) return; const t = clock.now(), replay = !clock.live;
  const parts = c.kind === 'train' ? trainCard(c.run, { t, replay, out: runs.includes(c.run) || (off.has(c.run.sys.key) && out([c.run], t).length > 0) }) : c.kind === 'trip' ? trip.card() : c.kind === 'notices' ? noticesCard(notices.list(), systems.get('bart'))
    : stationCard(c, { t, replay, alerts: c.sys.key === 'bart' ? notices.list().filter(a => a.stations.includes(c.sys.stations[c.i][3])) : [] });
  const wire = card.draw(parts, { ...how, behind: cards.length > 1 ? nameOf(cards[cards.length - 2]) : null });
  if (c.kind === 'trip' && wire) trip.wire(card.top);
  if (c.kind === 'train') { const y = moveAlong(card.main.querySelector('.stops'), c.run, t); if (how.fresh) card.main.scrollTop = Math.max(0, y - 90); }
}
/** Shows a card; the one before stays behind it. alone: a new start, nothing behind. */
function open(c, { alone = false, fly = false } = {}) {
  const keys = body.contains(document.activeElement) && document.activeElement !== body && !document.activeElement.closest('#map'), was = cards[cards.length - 1];
  if (!cards.length) card.from = document.activeElement; if (c.kind === 'station' && !c.others) c.others = nearby(c.sys, c.i);
  if (alone || (was?.kind === c.kind && c.kind !== 'station')) cards = cards.filter(x => !alone && x.kind !== c.kind); cards = [...cards.filter(x => !(x.kind === c.kind && x.run === c.run && x.i === c.i && x.sys === c.sys)), c].slice(-4);
  fold(); body.classList.add('carded'); draw({ fresh: true }); outline(); root.style.setProperty('--sheet', card.height + 'px');
  if (fly) flyTo(subject(c), c.kind === 'train' ? 14.6 : 13.6); else reveal();
  if (keys && (c.kind !== 'trip' || (trip.ends.from && trip.ends.to))) card.name.focus({ preventScroll: true });
  const t = clock.now(); say($('said'), c.kind === 'train' ? inWords(c.run, t, !clock.live) : c.kind === 'station' ? stationWords(c, t) : c.kind === 'trip' ? trip.words() : `${notices.list().length} notices`);
  link(c);
}
/** Marks on the map what the card shows. */
function outline() { const c = cards[cards.length - 1]; scene.mark(c?.kind === 'station' ? { station: { sys: c.sys, i: c.i } } : c?.kind === 'trip' ? { journey: trip.journey } : {}); }
function back() { cards.pop(); cards.length ? (draw({ fresh: true }), outline(), link(cards[cards.length - 1]), card.name.focus({ preventScroll: true })) : shut(); }
function shut() {
  const inside = $('card').contains(document.activeElement); cards = []; card.hide(); body.classList.remove('carded'); outline(); link(null); say($('said'), '');
  if (!inside) return; const { from } = card; if (from !== $('find') && from !== body && from?.isConnected && from.offsetParent) from.focus({ preventScroll: true }); else if (roomy.matches) $('find').focus({ preventScroll: true }); else $('dock').firstChild.focus({ preventScroll: true });
}
$('card').addEventListener('away', shut);

// --- moving the map ------------------------------------------------------------------------------------------------------------
const pads = () => roomy.matches ? { left: innerWidth > 1040 ? 376 : 16, right: 16, top: innerWidth > 1040 ? 16 : 120, bottom: 110 } : { left: 0, right: 0, top: 60, bottom: 66 };
const middle = () => { const { map } = scene; return map && map.getZoom() > 10.5 ? map.getCenter().toArray() : null; };
/** The part of the window no panel covers: [left, top, right, bottom]. */
const free = () => { const p = pads(); return roomy.matches ? [innerWidth > 700 && innerWidth <= 1040 ? 16 : p.left, p.top, innerWidth - (cards.length ? 404 : 16), innerHeight - p.bottom] : [0, p.top, innerWidth - (cards.length && innerWidth > 700 ? Math.min(400, innerWidth * .52) + 8 : 0), Math.max(p.top + 120, innerHeight - Math.max(cards.length ? 8 : p.bottom, card.height))]; };
/** How far the middle of the free part lies from the middle the map aims at. */
const aside = () => { const [l, t, r, b] = free(), p = scene.map.getPadding(); return [(l + r) / 2 - (p.left + innerWidth - p.right) / 2, (t + b) / 2 - (p.top + innerHeight - p.bottom) / 2]; };
function flyTo(p, zoom) { const { map } = scene; if (map && p) map.flyTo({ center: p, zoom: Math.max(zoom, Math.min(map.getZoom(), 16)), pitch: Math.max(map.getPitch(), 50), offset: aside(), duration: still ? 0 : 2200, essential: true }); }
/** Slides the map over if a panel hides what the card is about. */
function reveal() {
  const { map } = scene, p = subject(cards[cards.length - 1]); if (!map || !p || ride.run) return; const q = map.project(p), [l, t, r, b] = free();
  if (q.x < l + 30 || q.x > r - 30 || q.y < t + 30 || q.y > b - 40) map.easeTo({ center: p, offset: aside(), duration: still ? 0 : 600 });
}
function seeTrip(j) {
  const points = j.legs.flatMap(l => l.kind === 'walk' ? [l.from.p, l.to.p] : Array.from({ length: 13 }, (_, n) => along(l.run.track, l.run.pat.d[l.from] + n / 12 * (l.run.pat.d[l.to] - l.run.pat.d[l.from])).p));
  if (points.length) { const [l, t, r, b] = free(); scene.see(points, { padding: { left: l, top: t, right: innerWidth - r, bottom: innerHeight - b + 24 }, duration: 1600 }); }
}
function locate(found) {
  word('Asking where you are.', 20);
  navigator.geolocation.getCurrentPosition(({ coords: { longitude: x, latitude: y } }) => { if (x < -123.6 || x > -120.8 || y < 36.5 || y > 39.1) return word('You are too far from the Bay for this map.'); $('word').hidden = true; found([x, y]); }, () => word('This browser did not say where you are.'), { timeout: 15000, maximumAge: 120000 });
}
let homely = null;
function home(duration) { scene.home({ padding: pads(), ...(duration !== undefined && { duration }) }); homely = null; $('home').hidden = true; scene.map?.once('moveend', () => { const m = scene.map; homely = { c: m.project(m.getCenter()), at: m.getCenter(), zoom: m.getZoom(), turn: m.getBearing() }; }); }
function strayed() { const m = scene.map; if (!homely || ride.run) return; const q = m.project(homely.at); $('home').hidden = Math.abs(m.getZoom() - homely.zoom) < .5 && Math.hypot(q.x - homely.c.x, q.y - homely.c.y) < innerWidth * .2 && Math.abs(((m.getBearing() - homely.turn) % 360 + 540) % 360 - 180) < 25; }

// --- riding along --------------------------------------------------------------------------------------------------------------
let boarded = 0, before = null;
function board(run) {
  if (!scene.map || !run) return; if (off.has(run.sys.key)) toggle(run.sys.key); if (!runs.includes(run)) return;
  before = scene.map.getPadding(); boarded = performance.now(); body.classList.add('riding'); $('bar').hidden = false; fill($('bar'), rideBar(run, clock.now())); root.style.setProperty('--bar', $('bar').offsetHeight + 'px'); ride.start(run); scene.mark({}); $('tip').hidden = true; $('home').hidden = true;
  $('bar').querySelector('button').focus({ preventScroll: true }); say($('said'), `Riding along. ${inWords(run, clock.now(), !clock.live)} Press Escape to stop.`); word(touch.matches ? 'Pinch to come closer or go farther. Drag to get off.' : 'Scroll, or press + and −, to come closer or go farther.', 5);
}
/** Off the train: the panels come back, with the card of the train that was ridden. */
function alight() {
  const { run } = ride; ride.stop(); body.classList.remove('riding'); $('bar').hidden = true; $('word').hidden = true; const { map } = scene; if (!map) return;
  map.easeTo({ padding: pads(), pitch: Math.min(map.getPitch(), 60), duration: still ? 0 : 600 }); if (run) open({ kind: 'train', run }, { alone: cards[cards.length - 1]?.run !== run }); strayed();
}
/** While taking off, the middle of the picture slides from the part beside the panels to the middle of the window. */
function widen() { const x = Math.min(1, (performance.now() - boarded) / (still ? 1 : 1500)), f = 1 - x * x * (3 - 2 * x); if (before) { scene.map.setPadding(Object.fromEntries(Object.entries({ left: 0, right: 0, top: 0, bottom: 0, ...before }).map(([k, v]) => [k, v * f]))); if (x === 1) before = null; } }

// --- what the buttons do -------------------------------------------------------------------------------------------------------
const at = d => ({ sys: systems.get(d.sys), i: +d.i });
const press = {
  system: d => toggle(d.key), shut, back, notices: () => open({ kind: 'notices' }, { alone: true }), home: () => home(),
  scenic() { const run = scenic(runs, trains.spot, clock.now(), press.last, root.dataset.look === 'night'); if (!run || !scene.map) return word('No train to ride right now.'); press.last = run; fold(); board(run); }, last: null,
  about() { about($('about'), { systems, feeds, t: clock.real(), look }); $('about').showModal(); $('about').querySelector('.text').scrollTop = 0; },
  station: d => open({ kind: 'station', ...at(d) }), run: d => { const run = runBy(d.key); if (run) open({ kind: 'train', run }); },
  ride: () => board(cards[cards.length - 1].run), alight, zoom() { const { run } = cards[cards.length - 1]; if (off.has(run.sys.key)) toggle(run.sys.key); flyTo(subject({ kind: 'train', run }), 14.6); },
  from(d) { open({ kind: 'trip' }); trip.set('from', at(d)); }, to(d) { open({ kind: 'trip' }); trip.set('to', at(d)); }, swap: () => trip.swap(), way: d => trip.choose(+d.n),
  search() { fold(); body.classList.add('searching'); $('plate').classList.add('searching'); find.start(); }, lines() { fold(); body.classList.add('open'); $('plate').classList.add('open'); plate(); }, day() { fold(); if (cards.length) shut(); body.classList.add('strip'); strip.tick(clock.now()); }, fold: () => { find.close(); fold(); },
  credits() { $('credit').classList.add('unfolded'); },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b) press[b.dataset.do](b.dataset); });
/** On phones: puts away whatever sheet is open besides the card. */
function fold() { for (const c of ['open', 'searching']) { body.classList.remove(c); $('plate').classList.remove(c); } body.classList.remove('strip'); plate(); }

const find = finder({
  input: $('find'), list: $('found'), opened() { $('plate').classList.add('searching'); body.classList.add('searching'); }, closed() { $('find').value = ''; $('plate').classList.remove('searching'); body.classList.remove('searching'); },
  options(text) {
    const near = middle(), go = r => open({ kind: 'station', sys: r.sys, i: r.i, others: r.others }, { alone: true, fly: true }), own = (name, note, act) => ({ apart: true, body: html`<span><b class="to">${name}</b><small>${note}</small></span>`, go: act });
    const two = /^\s*(?:from\s+)?(.+?)\s+to\s+(.+)$/i.exec(text), ends = two && [two[1], two[2]].map(s => search(loaded(), s, { near, max: 1 })[0]);
    const both = ends?.[0] && ends[1] && own(`${ends[0].sys.stations[ends[0].i][0]} to ${ends[1].sys.stations[ends[1].i][0]}`, 'Plan this trip', () => { trip.ends.from = ends[0]; trip.ends.to = ends[1]; open({ kind: 'trip' }, { alone: true }); trip.plan(); });
    if (words(text).length) return [both, ...stations(loaded(), text, near, go)].filter(Boolean);
    return [own('Plan a trip', 'From one station to another', () => open({ kind: 'trip' }, { alone: true })), !framed && navigator.geolocation && own('Near me', 'The stations closest to you', () => locate(p => { const [r] = search(loaded(), '', { near: p, max: 1 }); if (r) go(r); })), ...stations(loaded(), '', near || [-122.27, 37.81], go, 5)].filter(Boolean);
  },
});
addEventListener('keydown', e => {
  const typing = e.target.closest?.('input, dialog'), { run } = ride; // a field with its list open keeps Escape to itself
  if (e.key === 'Escape' && !e.target.closest?.('dialog')) { if (run) alight(); else if (cards.length) shut(); else fold(); }
  else if (e.key === '/' && !typing && !run && !e.ctrlKey && !e.metaKey) { e.preventDefault(); press.search(); }
  else if (run && !typing && (e.key === '+' || e.key === '=' || e.key === '-')) ride.closer(e.key === '-' ? 1 / 1.3 : 1.3);
});
$('about').addEventListener('change', e => { if (e.target.name === 'look') { look = e.target.value; save(); light(clock.now()); } });
$('about').addEventListener('click', e => { if (e.target === $('about')) $('about').close(); });

// --- links -----------------------------------------------------------------------------------------------------------------------
const slug = s => words(s).join('-');
/** The station a link names. Two places of one name are told apart by the railroad: #station-santa-clara-vta. */
function linked(hash) {
  const name = /^#station-([a-z0-9-]+)$/.exec(hash)?.[1]; if (!name) return null;
  for (const s of loaded()) { const i = s.stations.findIndex(x => slug(x[0]) === name || `${slug(x[0])}-${s.key}` === name); if (i >= 0) return { sys: s, i }; }
  return null;
}
function link(c) {
  let hash = ''; if (c?.kind === 'station') { const name = '#station-' + slug(c.sys.stations[c.i][0]), l = linked(name); hash = l && l.sys === c.sys && l.i === c.i ? name : `${name}-${c.sys.key}`; }
  try { if (hash !== location.hash) history.replaceState(null, '', hash || location.pathname + location.search); } catch { /* a preview frame may not allow it */ }
}
let wanted = location.hash;
function follow() { const l = wanted && linked(wanted); if (!l) return; wanted = ''; open({ kind: 'station', ...l }, { alone: true, fly: true }); }
addEventListener('hashchange', () => { wanted = location.hash; follow(); });

// --- day and night -------------------------------------------------------------------------------------------------------------
let dark = null, aim = 0, dimmed = 0; // 0 by day, 1 at night: as painted, and as it should be
function light(t) { aim = look === 'day' ? 0 : look === 'night' ? 1 : darkness(t); if (dark === null || still || Math.abs(aim - dark) < .03) paint(aim); }
/** The sun is slow. When somebody turns the light, or goes to another hour, that takes a moment too. */
function dim(ms) { const by = aim - dark, x = (ms - dimmed) / 900; if (!by) dimmed = ms; else if (x > .07) { dimmed = ms; paint(Math.abs(by) <= x ? aim : dark + Math.sign(by) * Math.min(x, .34)); } }
function paint(m) {
  dark = m; const night = m < .5 ? 'day' : 'night'; scene.mood(m); trains.mood(m); sights.mood(m);
  if (root.dataset.look !== night) { root.dataset.look = night; document.querySelector('meta[name=theme-color]').content = night === 'day' ? '#4698b5' : '#081420'; }
}

// --- live reports --------------------------------------------------------------------------------------------------------------
const feeds = liveFeeds({ systems, now: clock.real, told: check, changed() { due = 0; plate(); draw({ gently: true }); } });
const notices = serviceAlerts({ systems, now: clock.real, changed() { plate(); draw({ gently: true }); } });
/** BART's board carries its own time. Where this device's clock is minutes off, and the server this page came from agrees with BART, the map goes by theirs. */
let checked = -1e9;
async function check(t) {
  if (Math.abs(t + 15 - clock.real()) < 90 || performance.now() - checked < 600000) return; checked = performance.now(); // the board itself runs up to half a minute behind
  const r = await fetch(`./?${Math.random()}`, { method: 'HEAD', cache: 'no-store' }).catch(() => null), s = r && stamped(r.headers); if (!s || t < s[0] - 90 || t > s[1] + 90) return;
  const by = (s[1] - s[0] < 2 ? s[0] : t + 15) - clock.real(); clock.mend(by); due = 0; word(`This device's clock is ${Math.round(Math.abs(by) / 60)} minutes ${by > 0 ? 'slow' : 'fast'}. The map goes by the right time.`, 15);
}
const strip = dayStrip({ root: $('day'), clock, moved() { due = 0; tick(); } });

// --- the loop --------------------------------------------------------------------------------------------------------------------
let ticked = 0, looked = 0;
/** The furniture's turn: once a second, more often while the day runs fast. */
function tick() { const t = clock.now(); strip.tick(t); light(t); plate(); if (ride.run) { if (fill($('bar'), rideBar(ride.run, t), true)) root.style.setProperty('--bar', $('bar').offsetHeight + 'px'); } else draw({ gently: true }); if (cards[cards.length - 1]?.kind === 'trip' && performance.now() - looked > (clock.live ? 30000 : 900)) { looked = performance.now(); trip.look(); } }
function frame(ms) {
  requestAnimationFrame(frame); const t = clock.now(); if (t > due || t < due - 16) muster(t); dim(ms);
  trains.frame(t, { picked: cards[cards.length - 1]?.kind === 'train' ? cards[cards.length - 1].run : null, ridden: ride.run });
  if (ride.run) { widen(); ride.frame(performance.now() / 1000); }
  if (ms - ticked > (clock.speed > 1 ? 120 : 1000) || ms < ticked) { ticked = ms; tick(); }
  watch(ms);
}
/** Ten seconds of slow frames, and the map gives up its finest detail, once and for good. */
let last = 0, since = 0, frames = 0;
function watch(ms) {
  const gap = ms - last; last = ms; if (slow || !scene.map || !ready || gap > 1000 || gap < 0) { since = ms; frames = 0; return; } frames++;
  if (ms - since < 10000) return; if ((ms - since) / frames > 40) { slow = true; scene.map.setPixelRatio(Math.min(devicePixelRatio || 1, 1.25)); scene.quality(1); trains.quality(0); sights.quality(0); } since = ms; frames = 0;
}

// --- making the map ---------------------------------------------------------------------------------------------------------------
async function stage() {
  scene = await makeScene($('map'), { base: 'scenery/', still, narrow: !roomy.matches, terrain: true });
  const { map } = scene; map.getCanvas().setAttribute('aria-label', 'Map. Arrow keys move it, plus and minus change the distance.');
  sights = landmarksLayer({ map, height: scene.height }); const height = p => Math.max(scene.height(p), sights.deck(p)); // trains cross on the bridges, not on the water below
  trains = trainsLayer({ map, bundle, height, still });
  const put = () => { for (const [layer, slot] of [[sights.layer, scene.slots.landmarks], [trains.layer, scene.slots.trains]]) if (!map.getLayer(layer.id)) map.addLayer(layer, slot); };
  put(); map.on('webglcontextrestored', () => map.once('style.load', put));
  ride = rider({ map, spot: run => trains.spot(run), height, still, dragged: alight, done: alight });
  home(0); if (off.size) scene.show(keysOn()); scene.draw(bundle, loaded()); paint(dark); due = 0;
  map.on('click', e => {
    const run = trains.hit(e.point, touch.matches ? 18 : 10), s = !run && scene.hit(e.point), far = !run && !s && trains.hit(e.point, 26); find.close(); if (ride.run) return; fold();
    if (run || far) open({ kind: 'train', run: run || far }, { alone: true }); else if (s) open({ kind: 'station', ...s }, { alone: true }); else if (cards.length && cards[cards.length - 1].kind !== 'trip') shut();
  });
  const over = e => { if (touch.matches || ride.run || e.originalEvent.buttons) { $('tip').hidden = true; return; } const run = trains.hit(e.point, 10), s = !run && scene.hit(e.point), text = run ? called(run) : s ? s.sys.stations[s.i][0] : ''; $('tip').hidden = !text; map.getCanvas().style.cursor = text ? 'pointer' : ''; if (text) { say($('tip'), text); $('tip').style.transform = `translate(${Math.min(e.point.x + 14, innerWidth - $('tip').offsetWidth - 8)}px, ${e.point.y + 16}px)`; } };
  map.on('mousemove', over); map.on('mouseout', () => { $('tip').hidden = true; }); map.on('moveend', strayed); map.on('dragstart', () => body.classList.add('used')); map.on('zoomstart', e => { if (e.originalEvent) body.classList.add('used'); });
  const appear = () => $('map').classList.add('ready'); map.once('load', appear); setTimeout(appear, 1500);
}

// --- loading --------------------------------------------------------------------------------------------------------------------
let ready = false; const lost = new Set();
const pause = () => new Promise(r => (window.requestIdleCallback || (f => setTimeout(f, 60)))(r, { timeout: 1500 }));
async function load(list) {
  const got = await Promise.allSettled(list.map(async s => { const r = await fetch(`data/${s.key}.json`); if (!r.ok) throw Error(s.name); systems.set(s.key, system(s, await r.json())); })), missing = list.filter((s, i) => got[i].status === 'rejected');
  if (missing.length) { word(`${missing.map(s => s.name).join(' and ')} did not load. Reload the page to try again.`, 20); for (const s of missing) lost.add(s.key); }
  for (const s of list) if (systems.has(s.key)) feeds.want(s.key, !off.has(s.key));
}
async function join() { sides = bundles(loaded()); scene.draw(bundle, loaded()); strip.show(shown()); muster(clock.now()); tick(); find.refresh(); follow(); }

async function begin() {
  furnish(); light(clock.now()); strip.tick(clock.now()); requestAnimationFrame(frame);
  const first = load(SYSTEMS.filter(s => s.core)).then(join), map = stage().catch(() => { $('map').classList.add('ready'); word('The map needs WebGL, which this browser does not offer. The station boards work: search for a station.', 60); });
  await first; feeds.start(); notices.start(); await map; await pause();
  await load(SYSTEMS.filter(s => !s.core)); await pause(); await join(); ready = true;
  if (location.protocol === 'https:' && !framed && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(r => setTimeout(() => r.active?.postMessage([location.pathname, ...performance.getEntriesByType('resource').map(e => e.name)].map(u => new URL(u, location).href)), 4000)).catch(quiet);
}
roomy.addEventListener('change', () => { furnish(); fold(); card.fit(); scene.map?.setPadding(pads()); }); touch.addEventListener('change', furnish); addEventListener('resize', () => { card.fit(); strip.tick(clock.now()); });
begin();

/** The insides, for testing from the console. */
window.trains = () => ({ runs, systems, scene, layer: trains, clock, pick: run => open({ kind: 'train', run }, { alone: true }), feeds, notices, ride });
