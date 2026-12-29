// The page: loads the timetables, makes the map, and joins the panels, the trains, the live reports and the clock together.
import { system, runsOn, out, over } from './lib/engine.js';
import { SYSTEMS } from './lib/look.js';
import { mapClock, stamped } from './lib/clock.js';
import { clock as say12, date, serviceDay, dayOf } from './lib/time.js';
import { darkness } from './lib/sun.js';
import { at as along } from './lib/geo.js';
import { bundles } from './lib/bundles.js';
import { liveFeeds } from './lib/live.js';
import { serviceAlerts } from './lib/alerts.js';
import { search, sights as seen, wish, words } from './lib/search.js';
import { json } from './lib/get.js';
import { makeScene, air } from './map/scene.js';
import { trainsLayer } from './map/trains.js';
import { landmarksLayer } from './map/landmarks.js';
import { rider } from './map/ride.js';
import { html, fill, say, mark, tell } from './ui/dom.js';
import { finder, stations } from './ui/find.js';
import { legend } from './ui/plate.js';
import { dayStrip } from './ui/day.js';
import { awake } from './ui/awake.js';
import { cardFrame } from './ui/card.js';
import { trainCard, called, inWords, along as moveAlong } from './ui/train.js';
import { stationCard, stationWords } from './ui/station.js';
import { tripPlanner } from './ui/trip.js';
import { noticesCard } from './ui/notices.js';
import { rideBar, scenic } from './ui/bar.js';
import { about } from './ui/about.js';
import { read, write } from './ui/link.js';

const $ = id => document.getElementById(id), body = document.body, root = document.documentElement;
const roomy = matchMedia('(min-width: 701px) and (min-height: 481px)'), beside = matchMedia('(min-width: 701px), (min-width: 560px) and (max-height: 480px)'), touch = matchMedia('(pointer: coarse)'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const framed = (() => { try { return self !== top; } catch { return true; } })();
const stored = () => { try { return JSON.parse(localStorage.getItem('trains')) || {}; } catch { return {}; } }, saved = stored(), kept = k => Array.isArray(saved[k]) ? saved[k] : [];
/** Keeps one setting. The others stay as they are now: the page may be open in a second tab. */
const save = part => { try { localStorage.setItem('trains', JSON.stringify({ ...stored(), ...part })); } catch { /* private window or preview: nothing is kept */ } };
try { if (!framed && location.search) history.replaceState(null, '', location.pathname + location.hash); } catch { /* it may stay */ } // social networks hang a tag on every address, to follow it around: not from here

const clock = mapClock(), systems = new Map(), off = new Set(kept('off')), quiet = () => {};
const loaded = () => SYSTEMS.map(s => systems.get(s.key)).filter(Boolean), shown = () => loaded().filter(s => !off.has(s.key)), keysOn = () => new Set(SYSTEMS.map(s => s.key).filter(k => !off.has(k)));
let look = saved.look || 'sun', lately = kept('lately').filter(Array.isArray), runs = [], counts = new Map(), told = new Set(), dawn = 0, cards = [], due = 0, slow = false; // dawn: when nothing at all is out, the moment the first train leaves

// Until the map is there, and if it never comes, the rest of the page talks to these.
let scene = { map: null, draw: quiet, show: quiet, mood: quiet, mark: quiet, see: quiet, home: quiet, hit: () => null }, trains = { set: quiet, frame: quiet, spot: () => null, hit: () => null, mood: quiet, quality: quiet }, sights = { mood: quiet, quality: quiet }, ride = { run: null, frame: quiet, stop: quiet };
let sides = { lines: [], side: () => 0 };
const bundle = { get lines() { return sides.lines; }, side: (run, d) => sides.side(run, d) };

// --- trains out now ------------------------------------------------------------------------------------------------------------
/** Works out again which trains are out at time t. */
function muster(t) {
  due = t + 15; const by = new Map(loaded().map(s => [s.key, out(runsOn(s, t), t)])); runs = shown().flatMap(s => by.get(s.key)); counts = new Map([...by].map(([k, l]) => [k, l.length])); told = new Set([...by].filter(([, l]) => l.some(r => r.live)).map(([k]) => k));
  dawn = ready && !lost.size && ![...counts.values()].some(Boolean) && loaded().flatMap(s => [t, t + 43200].flatMap(x => runsOn(s, x))).reduce((a, r) => !r.cancelled && r.D[0] > t && (!a || r.D[0] < a) ? r.D[0] : a, 0);
  trains.set(runs); const c = front(); if (c?.kind === 'train') c.run = runBy(c.run.key) || c.run;
}
const front = () => cards[cards.length - 1], today = () => serviceDay(clock.real()).ymd;
/** The run with this key: 'bart/1234567/20261224'. */
const runBy = key => runsOn(systems.get(key.split('/')[0]), dayOf(key.slice(key.lastIndexOf('/') + 1)).zero + 43200).find(r => r.key === key);

// --- the plate -----------------------------------------------------------------------------------------------------------------
let row = quiet;
/** Whether any railroad reports live just now. Without that the clock shows now, but nothing is "live". */
const heard = () => loaded().some(({ key }) => feeds.status(key).state === 'live');
function furnish() { row = legend($('lines'), touch.matches || !roomy.matches ? 44 : 36); plate(); }
function plate() {
  const t = clock.now(), n = runs.length, day = serviceDay(t).ymd === today() ? '' : date(t), when = clock.live ? 'now' : `at ${say12(t)}${day && ', ' + day}`, short = !roomy.matches && !body.classList.contains('open');
  say($('out'), !counts.size ? 'Loading the timetables' : dawn ? short ? `First train ${say12(dawn)}` : `Nothing runs ${clock.live ? 'right now' : 'then'}. First train at ${say12(dawn)}` : short ? `${n} out ${when.replace(/,.*/, '')}` : clock.live ? `${n} trains, cable cars and ferries out now` : `${n} out ${when}`);
  for (const { key } of SYSTEMS) row(key, !off.has(key), counts.has(key) ? counts.get(key) : '', !counts.has(key) ? lost.has(key) ? 'not loaded' : 'loading' : clock.live && feeds.status(key).state === 'live' ? 'live' : !clock.live && told.has(key) ? 'reported' : 'timetable');
  const list = notices.list(); for (const b of document.querySelectorAll('.notice')) { b.hidden = !list.length; say(b, list.length === 1 ? '1 notice' : `${list.length} notices`); }
  say($('dock-time'), say12(t)); say($('dock-live'), clock.live ? heard() ? 'Live' : 'Now' : pace(t, day) || (t < clock.real() ? 'Earlier today' : 'Later today'));
}
/** What sets the map's time apart from now: 'Dec 27, 60×'. day: as date() says it, or '' for today. */
const pace = (t, day = serviceDay(t).ymd === today() ? '' : date(t)) => [day.replace(/^\w+, /, ''), clock.speed ? clock.speed !== 1 && `${clock.speed}×` : 'paused'].filter(Boolean).join(', ').replace(/^p/, 'P');
/** A railroad comes onto the map or off it. Its live reports are read all the same: the boards show it whether it is drawn or not. */
function toggle(key, asked) {
  off.has(key) ? off.delete(key) : off.add(key); const on = !off.has(key); save({ off: [...off] }); if (asked) on ? $('word').hidden = true : word(`Off the map: ${SYSTEMS.find(s => s.key === key).name}. Press the name again to bring it back.`, 6); scene.show(keysOn()); strip.show(shown()); muster(clock.now());
  const c = front(); if (!on && c?.kind === 'train' && c.run.sys.key === key) shut(); tick();
}
/** One plain line at the top, for the few things that need saying. */
let hush = 0;
function word(text, secs = 9) { $('word').textContent = text; $('word').hidden = false; clearTimeout(hush); hush = setTimeout(() => { $('word').hidden = true; }, secs * 1000); }
/** Says what is wrong where the map would be, for as long as there is none. */
let bare = 'The map is still loading.';
function without(text) { bare = text; $('map').textContent = text; $('map').classList.add('none', 'ready'); }

// --- cards ---------------------------------------------------------------------------------------------------------------------
const card = cardFrame({ root: $('card'), wide: () => beside.matches, still, sized: () => { root.style.setProperty('--sheet', card.height + 'px'); reveal(); } });
const nameOf = c => c.kind === 'train' ? 'the train' : c.kind === 'station' ? c.sys.stations[c.i][0] : c.kind === 'trip' ? 'the trip' : 'the notices';
/** What the shown card is about: a place on the map, or null. */
const subject = c => c?.kind === 'train' ? trains.spot(c.run)?.p : c?.kind === 'station' ? [c.sys.stations[c.i][1], c.sys.stations[c.i][2]] : null;
const nearby = (sys, i) => { const [r] = search(loaded(), sys.stations[i][0], { near: [sys.stations[i][1], sys.stations[i][2]], max: 20 }).filter(r => (r.sys === sys && r.i === i) || r.others.some(o => o.sys === sys && o.i === i)); return r ? [{ sys: r.sys, i: r.i }, ...r.others].filter(o => o.sys !== sys || o.i !== i) : []; };

/** The stations opened last, for whoever comes back. Kept in this browser and nowhere else. */
const recent = () => lately.flatMap(([k, id]) => { const sys = systems.get(k), i = sys ? sys.stations.findIndex(s => s[3] === id) : -1; return i < 0 ? [] : [{ sys, i, others: nearby(sys, i) }]; }).filter((c, n, all) => !all.slice(0, n).some(p => p.others.some(o => o.sys === c.sys && o.i === c.i))); // one place, two railroads: once is enough
function recall({ sys, i, others }) { const here = [{ sys, i }, ...others].map(o => [o.sys.key, o.sys.stations[o.i][3]].join()); lately = [[sys.key, sys.stations[i][3]], ...lately.filter(l => !here.includes(l.join()))].slice(0, 3); save({ lately }); }

const trip = tripPlanner({
  systems: loaded, now: () => ({ t: clock.now(), live: clock.live, real: clock.real() }), alerts: () => notices.list(), near: () => middle(), recent, here: !framed && navigator.geolocation ? go => locate(p => { if (front()?.kind === 'trip' && !ride.run) go({ at: p, name: 'Where you are' }); }) : null,
  keyed: () => keyed, chosen(j, fresh) { if (front()?.kind !== 'trip' || ride.run) return; scene.mark({ journey: j }); if (j && fresh) { card.show('.chosen'); seeTrip(j); } if (fresh && trip.ends.from && trip.ends.to) tell(trip.words()); link(); }, changed: () => { if (front()?.kind === 'trip') draw(); }, typing: on => card.grow(on), share: !framed,
});
/** BART's notices about a place, whichever railroad's marker was tapped. */
const warnings = c => { const b = [c, ...c.others].find(p => p.sys.key === 'bart'); return b ? notices.list().filter(a => a.stations.includes(b.sys.stations[b.i][3])) : []; };
function draw(how = {}) {
  const c = front(); if (!c) return; const t = clock.now(), replay = !clock.live;
  const parts = c.kind === 'train' ? trainCard(c.run, { t, replay, today: today(), out: runs.includes(c.run) || (off.has(c.run.sys.key) && out([c.run], t).length > 0), share: !framed && clock.real() < over(c.run) }) : c.kind === 'trip' ? trip.card() : c.kind === 'notices' ? noticesCard(notices.list(), systems.get('bart'))
    : stationCard(c, { t, replay, today: today(), share: !framed, alerts: warnings(c) });
  const wire = card.draw(parts, { ...how, behind: cards.length > 1 ? nameOf(cards[cards.length - 2]) : null });
  if (how.fresh) $('card').scrollTop = 0; if (c.kind === 'trip' && wire) trip.wire(card.top);
  if (c.kind === 'train') { const y = moveAlong(card.main.querySelector('.stops'), c.run, t); if (how.fresh) card.main.scrollTop = Math.max(0, y - 90); }
}
/** Shows a card; the one before stays behind it. alone: a new start, nothing behind. */
function open(c, { alone = false, fly = false } = {}) {
  const keys = body.contains(document.activeElement) && document.activeElement !== body && !document.activeElement.closest('#map'), was = front(); wanted = ''; trip.rest();
  if (!cards.length) card.from = document.activeElement; if (c.kind === 'station') { c.others ||= nearby(c.sys, c.i); recall(c); }
  if (alone || (was?.kind === c.kind && c.kind !== 'station')) cards = cards.filter(x => !alone && x.kind !== c.kind); cards = [...cards.filter(x => !(x.kind === c.kind && x.run === c.run && x.i === c.i && x.sys === c.sys)), c].slice(-4);
  fold(); body.classList.add('carded'); draw({ fresh: true }); outline(); root.style.setProperty('--sheet', card.height + 'px');
  if (fly) visit(c); else reveal();
  if (keys && (c.kind !== 'trip' || (trip.ends.from && trip.ends.to))) card.name.focus({ preventScroll: true });
  const t = clock.now(); say($('said'), c.kind === 'train' ? inWords(c.run, t, !clock.live) : c.kind === 'station' ? stationWords(c, t) : c.kind === 'trip' ? trip.words() : `${notices.list().length} notices`);
  link();
}
/** Marks on the map what the card shows. */
function outline() { const c = front(); scene.mark(c?.kind === 'station' ? { station: { sys: c.sys, i: c.i } } : c?.kind === 'trip' ? { journey: trip.journey } : {}); }
function back() { cards.pop(); cards.length ? (draw({ fresh: true }), outline(), link(), card.name.focus({ preventScroll: true })) : shut(); }
function shut() {
  const inside = $('card').contains(document.activeElement); trip.rest(); cards = []; card.hide(); body.classList.remove('carded'); outline(); link(); say($('said'), '');
  if (!inside) return; const { from } = card; if (from !== $('find') && from !== body && from?.isConnected && from.offsetParent) from.focus({ preventScroll: true }); else if (roomy.matches) $('find').focus({ preventScroll: true }); else $('dock').firstChild.focus({ preventScroll: true });
}
$('card').addEventListener('away', shut);

// --- moving the map ------------------------------------------------------------------------------------------------------------
const across = () => root.clientWidth, down = () => root.clientHeight; // the page's own size; innerWidth and innerHeight shrink on an iPhone when somebody enlarges the page
const pads = () => roomy.matches ? { left: 386, right: 16, top: 16, bottom: 110 } : { left: 0, right: 0, top: 60, bottom: 66 };
const middle = () => { const { map } = scene; return map && map.getZoom() > 10.5 ? map.getCenter().toArray() : null; };
/** The part of the window no panel covers: [left, top, right, bottom]. */
const free = () => { const p = pads(); const drawn = across() <= 1040 && cards.length; /* the plate has drawn in its list */ return roomy.matches ? [drawn ? 16 : p.left, drawn ? 140 : p.top, across() - (cards.length ? 404 : 16), down() - p.bottom] : [0, p.top, across() - (cards.length && beside.matches ? Math.min(400, across() * .52) + 8 : 0), Math.max(p.top + 120, down() - Math.max(cards.length ? 8 : p.bottom, card.height))]; };
/** How far the middle of the free part lies from the middle the map aims at. */
const aside = (p = scene.map.getPadding()) => { const [l, t, r, b] = free(); return [(l + r) / 2 - (p.left + across() - p.right) / 2, (t + b) / 2 - (p.top + down() - p.bottom) / 2]; };
function flyTo(p, zoom) { const { map } = scene; if (map && p) map.flyTo({ center: p, zoom: Math.max(zoom, Math.min(map.getZoom(), 16)), pitch: Math.max(map.getPitch(), 50), offset: aside(), duration: still ? 0 : 2200, essential: true }); }
/** Flies to a sight that is no station, to the side it looks well from. */
function sight({ name, at, zoom, turn }) { const { map } = scene; if (!map) return word(bare); fold(); if (cards.length) shut(); map.flyTo({ center: at, zoom, bearing: turn, pitch: 62, offset: aside(), duration: still ? 0 : 2600, essential: true }); tell(`${name}, on the map.`); }
/** Flies to what a card is about. */
function visit(c) { if (c.kind === 'train' && !trains.spot(c.run)) trains.frame(clock.now(), { picked: c.run }); /* its railroad has only just come: it has no place before its first picture */ if (c.kind !== 'trip') flyTo(subject(c), c.kind === 'train' ? 14.6 : 13.6); else if (trip.journey) seeTrip(trip.journey); }
/** Slides the map over if a panel hides what the card is about. */
function reveal() {
  const { map } = scene, p = subject(front()); if (!map || !p || ride.run) return; const q = map.project(p), [l, t, r, b] = free();
  if (q.x < l + 30 || q.x > r - 30 || q.y < t + 30 || q.y > b - 40) map.easeTo({ center: p, offset: aside(landing?.padding), duration: still ? 0 : 600, ...landing });
}
function seeTrip(j) {
  const points = j.legs.flatMap(l => l.kind === 'walk' ? [l.from.p, l.to.p] : Array.from({ length: 13 }, (_, n) => along(l.run.track, l.run.pat.d[l.from] + n / 12 * (l.run.pat.d[l.to] - l.run.pat.d[l.from])).p));
  if (points.length) { const [l, t, r, b] = free(); scene.see(points, { padding: { left: l, top: t, right: across() - r + (roomy.matches ? 110 : 20), bottom: down() - b + 24 }, duration: 1600 }); }
}
function locate(found) {
  word('Asking where you are.', 20);
  navigator.geolocation.getCurrentPosition(({ coords: { longitude: x, latitude: y } }) => { if (x < -123.6 || x > -120.8 || y < 36.5 || y > 39.1) return word('You are too far from the Bay for this map.'); $('word').hidden = true; found([x, y]); }, () => word('This browser did not say where you are.'), { timeout: 15000, maximumAge: 120000 });
}
let homely = null;
function home(duration) {
  const m = scene.map, there = () => { homely = { c: m.project(m.getCenter()), at: m.getCenter(), zoom: m.getZoom(), turn: m.getBearing() }; };
  scene.home({ padding: pads(), ...(duration !== undefined && { duration }) }); homely = null; $('home').hidden = true; if (m) m.isMoving() ? m.once('moveend', there) : there();
}
function strayed() { const m = scene.map; if (!homely || ride.run) return; const q = m.project(homely.at); $('home').hidden = Math.abs(m.getZoom() - homely.zoom) < .5 && Math.hypot(q.x - homely.c.x, q.y - homely.c.y) < innerWidth * .2 && Math.abs(((m.getBearing() - homely.turn) % 360 + 540) % 360 - 180) < 25; }

// --- riding along --------------------------------------------------------------------------------------------------------------
let boarded = 0, before = null, hurry = 0; // hurry: the pace before, if it was too fast for riding along
const lamp = awake(() => ride?.run && (clock.live || clock.speed)); // the screen stays on during a ride
const barOf = (run, t) => rideBar(run, t, !clock.live && [say12(t), pace(t)]);
function board(run) {
  if (!scene.map || !run) return; if (off.has(run.sys.key)) toggle(run.sys.key); if (!runs.includes(run)) return; wanted = ''; if (clock.speed > 10) { hurry = clock.speed; clock.play(10); }
  before = scene.map.getPadding(); boarded = performance.now(); body.classList.add('riding', 'used'); $('bar').hidden = false; fill($('bar'), barOf(run, clock.now())); ride.start(run); lamp(); scene.mark({}); $('tip').hidden = true; $('home').hidden = true;
  $('bar').querySelector('button').focus({ preventScroll: true }); say($('said'), `Riding along. ${inWords(run, clock.now(), !clock.live)} Press Escape to stop.`); word(touch.matches ? 'Pinch to come closer or go farther. Drag to get off.' : 'Scroll, or press + and −, to come closer or go farther.', 5);
}
/** Off the train: the panels come back, with the card of the train that was ridden. */
function alight() {
  const { run } = ride, keys = $('bar').contains(document.activeElement); ride.stop(); lamp(); if (hurry && clock.speed === 10) clock.play(hurry); hurry = 0; body.classList.remove('riding'); $('bar').hidden = true; $('word').hidden = true; const { map } = scene; if (!map) return;
  landing = { padding: pads(), pitch: Math.min(map.getPitch(), 60) }; map.easeTo({ ...landing, duration: still ? 0 : 600 }); if (run) open({ kind: 'train', run }); if (keys) card.name.focus({ preventScroll: true }); strayed();
}
let landing = null; // after a ride: the padding and the tilt the map goes back to. A card that opens or a finger on the map cuts that short, so it is taken up again when that is over.
function landed() {
  const { map } = scene; if (!landing || !map || map.isMoving()) return; const p = map.getPadding(), { padding, pitch } = landing, there = Object.keys(padding).every(k => Math.abs((p[k] || 0) - padding[k]) < 1) && map.getPitch() < 60.5;
  if (there || ride.run) landing = null; else map.easeTo({ padding, pitch, duration: still ? 0 : 600 });
}
/** While taking off, the middle of the picture slides from the part beside the panels to the middle of the window. */
function widen() { const x = Math.min(1, (performance.now() - boarded) / (still ? 1 : 1500)), f = 1 - x * x * (3 - 2 * x); if (before) { scene.map.setPadding(Object.fromEntries(Object.entries({ left: 0, right: 0, top: 0, bottom: 0, ...before }).map(([k, v]) => [k, v * f]))); if (x === 1) before = null; } }

// --- what the buttons do -------------------------------------------------------------------------------------------------------
const at = d => ({ sys: systems.get(d.sys), i: +d.i });
const press = {
  system: d => toggle(d.key, true), shut, back, notices: () => open({ kind: 'notices' }, { alone: true }), home: () => home(),
  scenic() { if (!scene.map) return word(bare); const run = scenic(runs, clock.now(), press.last, root.dataset.look === 'night'); if (!run) return word(dawn ? `Nothing runs ${clock.live ? 'right now' : 'at this hour'}. The first train leaves at ${say12(dawn)}.` : 'No train to ride right now.'); press.last = run; fold(); board(run); }, last: null,
  about() { about($('about'), { systems, feeds, t: clock.real(), look }); $('about').showModal(); $('about').querySelector('.text').scrollTop = 0; }, unabout: () => $('about').close(),
  station: d => open({ kind: 'station', ...at(d) }), run: d => { const run = runBy(d.key); if (run) open({ kind: 'train', run }); },
  ride: () => scene.map ? board(front().run) : word(bare), alight, zoom() { if (!scene.map) return word(bare); const { run } = front(); if (off.has(run.sys.key)) toggle(run.sys.key); visit({ kind: 'train', run }); },
  from(d) { open({ kind: 'trip' }); trip.set('from', at(d)); }, to(d) { open({ kind: 'trip' }); trip.set('to', at(d)); }, swap: () => trip.swap(), way: d => trip.choose(+d.n),
  search() { fold(); body.classList.add('searching'); $('plate').classList.add('searching'); find.start(); }, lines() { fold(); body.classList.add('open'); $('plate').classList.add('open'); plate(); $('lines').querySelector('button').focus({ preventScroll: true }); },
  day() { fold(); if (cards.length) shut(); body.classList.add('strip'); strip.tick(clock.now()); $('day').querySelector('.ribbon').focus({ preventScroll: true }); }, fold: leave,
  credits() { $('credit').classList.add('unfolded'); },
  share,
};
document.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b) press[b.dataset.do](b.dataset); });
for (const id of ['plate', 'card']) $(id).addEventListener('click', quiet); // Safari on an iPhone makes a click of a tap on plain paper only where somebody listens; an open list closes by it
/** On phones: puts away whatever sheet is open besides the card. */
function fold() { for (const c of ['open', 'searching']) { body.classList.remove(c); $('plate').classList.remove(c); } body.classList.remove('strip'); plate(); }

/** Puts a sheet away by hand. Whoever uses the keyboard is back at the button that opened it. */
function leave() {
  const n = ['searching', 'open', 'strip'].findIndex(c => body.classList.contains(c)), at = document.activeElement, lost = at === body || $('plate').contains(at) || $('day').contains(at);
  find.close(); fold(); if (n >= 0 && lost && !roomy.matches) $('dock').querySelector(`[data-do=${['search', 'lines', 'day'][n]}]`).focus({ preventScroll: true });
}

const find = finder({
  input: $('find'), list: $('found'), opened() { $('plate').classList.add('searching'); body.classList.add('searching'); }, closed() { $('find').value = ''; $('plate').classList.remove('searching'); body.classList.remove('searching'); },
  options(text) {
    const near = middle(), go = r => open({ kind: 'station', sys: r.sys, i: r.i, others: r.others }, { alone: true, fly: true }), own = (name, note, act) => ({ apart: true, body: html`<span><b class="to">${name}</b><small>${note}</small></span>`, go: act });
    const list = s => stations(loaded(), s, near, go, 7, { see: sight }), end = (s, by = near) => { const [r] = search(loaded(), s, { near: by, max: 1 }), v = (!r || r.loose) && seen(s).find(x => x.walk && !(r && x.loose)); return v ? { at: v.at, name: v.name } : r; }, label = p => p.sys ? p.sys.stations[p.i][0] : p.name;
    const between = (from, to) => { trip.ends.from = from; trip.ends.to = to; open({ kind: 'trip' }, { alone: true }); trip.plan(); };
    // "Fruitvale to SFO"; "to SFO" and "how do I get to SFO" leave the start open; "ferry to Sausalito" says which landing is meant, and nothing about the start.
    const { start, goal, by, from: leaving } = wish(text), full = s => by && end(`${by} ${s}`) ? `${by} ${s}` : s, from = start && (goal || leaving) ? end(full(start)) : null;
    if (goal) {
      const by = from && /^(the )?(international |intl )?airport$/i.test(goal) ? from.at || from.sys.stations[from.i].slice(1, 3) : near, s = full(goal), to = end(s, by); if (!to) return list(goal); // the airport on this side of the Bay
      if (!from) return [own(`Trip to ${label(to)}`, 'Choose where it starts', () => between(null, to)), ...list(s)];
      const more = to.sys ? search(loaded(), s, { near: by, max: 4 }).slice(1).filter(r => ![r, ...r.others].some(x => x.sys === from.sys && x.i === from.i)).slice(0, 2) : []; // what else the end may mean
      return [to, ...more].map(to => own(`${label(from)} to ${label(to)}`, 'Plan this trip', () => between(from, to)));
    }
    if (from) return [own(`Trip from ${label(from)}`, 'Choose where it ends', () => between(from, null)), ...list(start)];
    if (words(text).length) return list(start || text);
    return [own('Plan a trip', 'From one station to another', () => open({ kind: 'trip' }, { alone: true })), !framed && navigator.geolocation && own('Near me', 'The stations closest to you', () => locate(p => { const [r] = search(loaded(), '', { near: p, max: 1 }); if (r && !ride.run) go(r); })), ...stations(loaded(), '', near || [-122.27, 37.81], go, 5, { first: recent() })].filter(Boolean);
  },
});
addEventListener('keydown', e => {
  const typing = e.target.closest?.('input, dialog'), { run } = ride; // a field with its list open keeps Escape to itself
  if (e.key === 'Escape' && !e.target.closest?.('dialog')) { if (run) alight(); else if (cards.length) shut(); else leave(); }
  else if (e.key === '/' && !typing && !run && !e.ctrlKey && !e.metaKey) { e.preventDefault(); press.search(); }
  else if (run && !typing && (e.key === '+' || e.key === '=' || e.key === '-')) ride.closer(e.key === '-' ? 1 / 1.3 : 1.3);
});
$('about').addEventListener('change', e => { if (e.target.name === 'look') { look = e.target.value; save({ look }); light(clock.now()); } });
$('about').addEventListener('click', e => { if (e.target === $('about')) $('about').close(); });

// --- links -----------------------------------------------------------------------------------------------------------------------
/** What leads back to the shown card. given: to somebody else, for whom 'now' would be another time and other trains. The same goes for 'now' on a map that shows another hour. */
const address = (given = !clock.live) => { const c = front(), j = trip.journey; if (c?.kind !== 'trip') return write(c); const { from, to, when, at } = trip.asked; return write({ kind: 'trip', from, to, ...(given && when === 'now' && j?.legs.length ? { when: 'leave', at: Math.floor(j.dep / 60) * 60 } : { when, at }) }); };
/** The address bar follows the card, so that a reload, a bookmark or a copied address leads back to it. */
function link() { try { const hash = address(); if (hash !== location.hash) history.replaceState(null, '', hash || location.pathname + location.search); } catch { /* a preview frame may not allow it */ } }
/** Sends the card's address on: phones have their own way of asking to whom, elsewhere it is copied. */
async function share() {
  const c = front(), url = location.origin + location.pathname + address(true), what = c.kind === 'train' ? called(c.run) : c.kind === 'trip' ? trip.name : c.sys.stations[c.i][0];
  try { if (touch.matches && navigator.share) return await navigator.share({ title: what, url }); await navigator.clipboard.writeText(url); word(`A link to this ${c.kind} is copied. Paste it wherever you like.`); }
  catch (e) { if (e.name !== 'AbortError') word('This browser does not let the page copy. The address at the top of the window leads here: copy that.', 15); }
}
let wanted = location.hash;
/** Opens what the address names, once its railroads have arrived. */
function follow() {
  const l = wanted && read(wanted, loaded()); if (!l) return; wanted = ''; if (ride.run) alight();
  if (l.kind === 'station') return open(l, { alone: true, fly: true });
  if (l.kind === 'trip') { if (l.at < clock.real() - 1800) l.when = 'now'; open({ kind: 'trip' }, { alone: true }); return trip.start(l); }
  const run = runBy(l.key); if (run && clock.real() < over(run) + 600) { if (off.has(run.sys.key)) toggle(run.sys.key); if (!clock.live) { clock.goLive(); muster(clock.now()); } return open({ kind: 'train', run }, { alone: true, fly: true }); }
  link(); word(run ? 'The train in this link has arrived.' : 'The train in this link is not in the timetable any more.');
}
/** Says so when an address leads nowhere although everything is here. */
function nowhere() { if (!ready || lost.size || !/^#(station|train|trip)-/.test(wanted)) return; wanted = ''; link(); word('This link leads to nothing on this map.'); }
addEventListener('hashchange', () => { wanted = location.hash; follow(); nowhere(); });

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
const strip = dayStrip({ root: $('day'), clock, heard, moved() { due = 0; tick(); } });

// --- the loop --------------------------------------------------------------------------------------------------------------------
let ticked = 0, looked = 0;
/** The furniture's turn: once a second, more often while the day runs fast. */
new ResizeObserver(() => root.style.setProperty('--bar', $('bar').offsetHeight + 'px')).observe($('bar')); // the credits stand on it, however many rows its words take
function tick() { const t = clock.now(); strip.tick(t); light(t); plate(); if (ride.run) { fill($('bar'), barOf(ride.run, t), true); lamp(); } else draw({ gently: true }); if (front()?.kind === 'trip' && !ride.run && performance.now() - looked > (clock.live ? 30000 : 900)) { looked = performance.now(); trip.look(); } }
let part = { of: null, keys: null };
/** The trains of a planned trip, by their keys. */
function keysOf(j) { if (j !== part.of) part = { of: j, keys: j && new Set(j.legs.filter(l => l.kind === 'ride').map(l => l.run.key)) }; return part.keys; }
function frame(ms) {
  requestAnimationFrame(frame); const t = clock.now(); if (t > due || t < due - 16) muster(t); dim(ms);
  const c = front(); trains.frame(t, { picked: c?.kind === 'train' ? c.run : null, ridden: ride.run, planned: c?.kind === 'trip' && !ride.run ? keysOf(trip.journey) : null });
  if (ride.run) { widen(); ride.frame(performance.now() / 1000); }
  if (ms - ticked > (clock.speed > 1 ? 120 : 1000) || ms < ticked) { ticked = ms; tick(); }
  watch(ms);
}
/** Four seconds of slow pictures, and the map gives up its finest detail, once and for good. Only frames of a map in motion count, two pictures one after the other: a map nobody moves hardly draws, and would hide how slow it is. */
let last = 0, spent = 0, drawn = 0, painted = false, moving = false;
function watch(ms) {
  const gap = ms - last, counts = painted && moving; last = ms; moving = painted; painted = false; if (slow || !scene.map || !ready) return; if (gap > 1000 || gap < 0) { spent = drawn = 0; return; }
  if (!counts) return; spent += gap; if (++drawn < 40 || spent < 4000) return;
  if (spent / drawn > 40) { slow = true; scene.map.setPixelRatio(Math.min(devicePixelRatio || 1, 1.25)); scene.quality(1); trains.quality(0); sights.quality(0); } spent = drawn = 0;
}

// --- making the map ---------------------------------------------------------------------------------------------------------------
let short = false;
async function stage() {
  scene = await makeScene($('map'), { base: 'scenery/', still, narrow: !roomy.matches, terrain: true, dark, missed() { if (!short) word(navigator.onLine ? 'Part of the map did not load. Reload the page to try again.' : 'Without a connection the map shows only what this browser has kept.', 15); short = true; } });
  const { map } = scene; map.on('render', () => { painted = map.areTilesLoaded(); }); map.getCanvas().setAttribute('aria-label', 'Map. Arrow keys move it, plus and minus change the distance.');
  sights = landmarksLayer({ map, height: scene.height, air, guest: () => ride?.run && trains.spot(ride.run)?.p }); const height = p => Math.max(scene.height(p), sights.deck(p)); // trains cross on the bridges, not on the water below
  trains = trainsLayer({ map, bundle, height, still });
  const put = () => { for (const [layer, slot] of [[sights.layer, scene.slots.landmarks], [trains.layer, scene.slots.trains]]) if (!map.getLayer(layer.id)) map.addLayer(layer, slot); };
  put(); let away = 0; const stopped = 'The map has stopped. Reload the page to see it again.';
  map.on('webglcontextlost', () => { $('map').classList.add('away'); away = setTimeout(() => word(stopped, 3600), 8000); });
  map.on('webglcontextrestored', () => { clearTimeout(away); map.once('style.load', () => { $('map').classList.remove('away'); if ($('word').textContent === stopped) $('word').hidden = true; put(); scene.again(); outline(); }); });
  ride = rider({ map, spot: run => trains.spot(run), height, still, dragged: alight, done: alight });
  home(0); if (off.size) scene.show(keysOn()); scene.draw(bundle, loaded()); paint(dark); due = 0;
  if (cards.length) { outline(); setTimeout(() => { if (cards.length && !ride.run) visit(front()); }, 100); } // opened before there was a map
  map.on('click', e => {
    const run = trains.hit(e.point, touch.matches ? 18 : 10), s = !run && scene.hit(e.point), far = !run && !s && trains.hit(e.point, 26); find.close(); if (ride.run) return; fold();
    if (run || far) open({ kind: 'train', run: run || far }, { alone: true }); else if (s) open({ kind: 'station', ...s }, { alone: true }); else if (cards.length && front().kind !== 'trip') shut();
  });
  // Two fingers on a Mac's trackpad: Safari tells of them in its own way, and would enlarge the whole page.
  let pinch = 1; for (const kind of ['gesturestart', 'gesturechange']) $('map').addEventListener(kind, e => {
    if (touch.matches) return; e.preventDefault(); const by = kind === 'gesturestart' ? 1 : e.scale / pinch; pinch = kind === 'gesturestart' ? 1 : e.scale; if (by === 1) return; body.classList.add('used');
    if (ride.run) ride.closer(by); else map.easeTo({ zoom: map.getZoom() + Math.log2(by), around: map.unproject([e.clientX, e.clientY]), duration: 0 });
  }, { passive: false });
  const over = e => { if (touch.matches || ride.run || e.originalEvent.buttons) { $('tip').hidden = true; return; } const run = trains.hit(e.point, 10), s = !run && scene.hit(e.point), text = run ? called(run) : s ? s.sys.stations[s.i][0] : ''; $('tip').hidden = !text; map.getCanvas().style.cursor = text ? 'pointer' : ''; if (text) { say($('tip'), text); $('tip').style.transform = `translate(${Math.min(e.point.x + 14, innerWidth - $('tip').offsetWidth - 8)}px, ${e.point.y + 16}px)`; } };
  map.on('mousemove', over); map.on('mouseout', () => { $('tip').hidden = true; }); map.on('moveend', () => { strayed(); if (landing) setTimeout(landed); }); map.on('dragstart', () => body.classList.add('used')); map.on('zoomstart', e => { if (e.originalEvent) body.classList.add('used'); });
  const appear = () => $('map').classList.add('ready'); map.once('load', appear); setTimeout(appear, 1500);
}

// --- loading --------------------------------------------------------------------------------------------------------------------
let ready = false; const come = new Map(), lost = new Set(); // timetables that are here but not on the map yet; those that did not come
const pause = () => new Promise(r => (window.requestIdleCallback || (f => setTimeout(f, 60)))(r, { timeout: 1500 }));
/** Brings the timetables of these railroads. What has come is on the map at the latest three seconds after the first, whatever the others do. */
async function load(list) {
  let soon = 0;
  await Promise.all(list.map(async s => { try { come.set(s.key, system(s, await json(`data/${s.key}.json`))); soon ||= setTimeout(() => { soon = 0; join(); }, 3000); } catch { lost.add(s.key); } }));
  clearTimeout(soon); if (come.size || !systems.size) join();
  const missing = list.filter(s => lost.has(s.key)); if (missing.length) word(`${missing.map(s => s.name).join(' and ')} did not load. Reload the page to try again.`, 20);
}
/** Puts what has come on the map. Until then nothing on the page knows of a railroad: its trains must not be there before their lines are laid out. */
function join() {
  for (const [key, sys] of come) { systems.set(key, sys); feeds.want(key, true); } come.clear(); sides = bundles(loaded()); scene.draw(bundle, loaded()); strip.show(shown());
  for (const c of cards) if (c.kind === 'station') c.others = nearby(c.sys, c.i); if (front()?.kind === 'trip' && !ride.run) trip.plan(false); // more railroads, more boards and ways
  muster(clock.now()); tick(); find.refresh(); follow(); if (systems.size) { feeds.start(); notices.start(); }
}

async function begin() {
  furnish(); light(clock.now()); strip.tick(clock.now()); requestAnimationFrame(frame);
  const most = secs => new Promise(r => setTimeout(r, secs * 1000)), first = load(SYSTEMS.filter(s => s.core));
  const map = stage().catch(e => { console.error(e); without(window.maplibregl ? 'The map needs WebGL, which this browser does not offer. The station boards work: search for a station.' : 'The map did not load. Reload the page to try again. The station boards work without it.'); });
  await Promise.race([Promise.all([first, map]), most(10)]); await pause(); // the first picture has the connection to itself, for a while
  await load(SYSTEMS.filter(s => !s.core)); await first; ready = true; nowhere();
  if (location.protocol === 'https:' && !framed && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(r => setTimeout(() => r.active?.postMessage([location.pathname, ...performance.getEntriesByType('resource').map(e => e.name)].map(u => new URL(u, location).href)), 4000)).catch(quiet);
}
let keyed = false; // the keyboard was used last, not a finger or the mouse
addEventListener('keydown', () => { keyed = true; }, true); addEventListener('pointerdown', () => { keyed = false; }, true);
/** An on-screen keyboard covers the page without telling it; and while someone has enlarged the whole page, fingers on the map move the page, or there would be no way back. */
function viewed() {
  const { scale, height, offsetTop } = visualViewport, plain = scale < 1.02; body.classList.toggle('enlarged', !plain);
  root.style.setProperty('--keys', `${plain ? Math.max(0, Math.round(down() - height - offsetTop)) : 0}px`); root.style.setProperty('--pan', `${plain ? Math.round(offsetTop) : 0}px`); card.fit();
}
if (window.visualViewport) for (const e of ['resize', 'scroll']) visualViewport.addEventListener(e, viewed);
roomy.addEventListener('change', () => { furnish(); fold(); card.fit(); scene.map?.setPadding(pads()); }); touch.addEventListener('change', furnish);
let sized = 0, breadth = across(), whole = false; // whole: the map showed the whole Bay before
addEventListener('resize', () => {
  card.fit(); strip.tick(clock.now()); if (across() === breadth) return; breadth = across(); if (!sized) whole = $('home').hidden && !cards.length; clearTimeout(sized); // not for a keyboard or an address bar, which only change the height
  sized = setTimeout(() => { sized = 0; const c = front(); if (ride.run || !scene.map) return; if (c) c.kind === 'trip' ? visit(c) : reveal(); else if (whole) home(still ? 0 : 500); }, 350); // a phone turned on its side: what the card is about comes out from under it, and the whole Bay stays whole
});
let paused = 0; // a replay does not run on where nobody sees it
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (!clock.live && clock.speed) { paused = clock.speed; clock.play(0); } } else if (paused) { if (!clock.live && !clock.speed) clock.play(paused); paused = 0; } });
begin();

/** The insides, for testing from the console. */
window.trains = () => ({ runs, systems, scene, layer: trains, clock, pick: run => open({ kind: 'train', run }, { alone: true }), feeds, notices, ride, fine() { slow = true; } }); // fine: keep all detail, however slow the machine
