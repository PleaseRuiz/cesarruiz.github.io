import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { runsOn, out, plan, apply, where, departures } from '../lib/engine.js';
import { at as along, hav } from '../lib/geo.js';
import { dayOf } from '../lib/time.js';
import { all } from './frozen.js';
import { html } from '../ui/dom.js';
import { band, until, truth } from '../ui/words.js';
import { trainCard, doing, inWords } from '../ui/train.js';
import { stationCard, board, calls } from '../ui/station.js';
import { noticesCard } from '../ui/notices.js';
import { scenic, rideBar } from '../ui/bar.js';
import { tripPlanner } from '../ui/trip.js';
import { bundles } from '../lib/bundles.js';
import { stations as marks, names, places } from '../map/network.js';

const file = p => new URL('../' + p, import.meta.url), text = p => readFileSync(file(p), 'utf8');
const sys = Object.fromEntries(all().map(s => [s.key, s])), NOON = 1797969600 + 30 * 60; // Tue, Dec 22, 2026, 12:30 PM
const station = (key, name) => sys[key].stations.findIndex(s => s[0] === name);

test('the page announces every module it will need, so that they load at once', () => {
  const need = new Set(), walk = p => { if (need.has(p)) return; need.add(p); for (const [, q] of text(p).matchAll(/^import .* from '(\.[^']+)'/gm)) walk(new URL(q, file(p)).pathname.split('/trains/').pop()); }; walk('app.js'); need.delete('app.js');
  assert.deepEqual([...text('index.html').matchAll(/rel="modulepreload" href="([^"]+)"/g)].map(m => m[1]).sort(), [...need].sort());
});

test('nothing in the page is written in a way that stops an iPhone from before iOS 16.4', () => { // one such pattern anywhere, and none of the scripts there would run
  for (const [, p] of text('index.html').matchAll(/rel="modulepreload" href="([^"]+)"/g)) assert.doesNotMatch(text(p), /\(\?<[=!]/, p);
  assert.doesNotMatch(text('app.js'), /\(\?<[=!]/); assert.doesNotMatch(text('sw.js'), /\(\?<[=!]/);
});

test('the scripts no other test loads are at least written correctly', () => {
  for (const p of ['app.js', 'sw.js', 'settings.js', 'relay/worker.js']) { const { status, stderr } = spawnSync(process.execPath, ['--input-type=module', '--check', '-'], { input: text(p), encoding: 'utf8' }); assert.equal(status, 0, `${p}: ${stderr}`); }
});

test('every file and every button the page names exists', () => {
  const page = text('index.html'), app = text('app.js'), ui = readdirSync(file('ui/')).map(f => text(`ui/${f}`)).join('');
  for (const [, p] of page.matchAll(/(?:href|src)="(?!http)([^"]+)"/g)) assert.ok(existsSync(file(p)), p);
  const from = app.indexOf('const press = {') + 'const press = {'.length, known = new Set(keys(app.slice(from, app.indexOf("document.addEventListener('click'")))), used = new Set([...(page + ui).matchAll(/data-do="(\w+)"/g)].map(m => m[1]));
  for (const name of used) assert.ok(known.has(name), `nothing happens on ${name}`); for (const name of known) assert.ok(used.has(name) || name === 'last', `no button for ${name}`);
});
/** The names an object defines, not the words inside its functions. text: from after its opening brace. */
function keys(text) {
  const flat = text.replace(/\/\/.*$/gm, '').replace(/`(?:\\.|\$\{[^}]*\}|[^`])*`|'(?:\\.|[^'])*'/g, '0'); let depth = 0, out = '';
  for (const c of flat) { if ('({['.includes(c)) depth++; else if (')}]'.includes(c)) { if (!depth--) break; } else if (!depth) out += c; }
  return out.split(',').map(s => /^\s*(?:get |async )?(\w+)/.exec(s)?.[1]).filter(Boolean);
}

test('text from outside is escaped', () => {
  assert.equal(String(html`<b>${'<i>&"'}</b>${[html`<u>${1}</u>`, null, false]}`), '<b>&lt;i&gt;&amp;&quot;</b><u>1</u>');
  const { main } = noticesCard([{ id: 'x"', title: '<img src=x>', text: '<script>', stations: ['MCAR"'] }], sys.bart); assert.doesNotMatch(String(main), /<img|<script/);
});

test('bands of color can be read', () => {
  const lum = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
  for (const c of ['#ed1c24', '#ffdd00', '#f7941d', '#4db848', '#00a6e9', '#8d9ba1', '#7a3b9a', '#b49a36', '#a96614', '#bf2b45', '#d5d5d5']) { const [, a, b] = /--c:(#\w+);--on:(#\w+)/.exec(band(c)), [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); assert.ok((x + .05) / (y + .05) >= 4.5, c); }
});

test('minutes up to an hour, then the clock', () => {
  assert.deepEqual([20, 80, 3500, 3600].map(s => until(NOON + s, NOON)), [{ big: 'now', small: '' }, { big: '1', small: 'min' }, { big: '58', small: 'min' }, { big: '1:30', small: 'PM' }]);
});

test('a train on its timetable never claims to be live', () => {
  const run = out(runsOn(sys.caltrain, NOON), NOON)[0], card = trainCard(run, { t: NOON, replay: false, out: true });
  assert.equal(truth(run, NOON, false).lead, 'From the timetable.'); assert.match(String(card.top), /No live reports for Caltrain/); assert.match(card.name, /^Caltrain to /); assert.equal((String(card.main).match(/<li/g) || []).length, run.D.length);
  assert.equal(doing(run, run.A[run.A.length - 1] + 5).what, 'Arrived'); assert.equal(doing(run, run.D[0] - 30).what, 'Leaves');
});

test('a station board: directions apart, soonest first, nothing from tonight at noon', () => {
  const groups = board(sys.bart, station('bart', 'MacArthur'), NOON); assert.equal(groups.length, 2);
  for (const g of groups) { assert.ok(g.toward); const t = g.rows.map(r => r.trains[0].dep); assert.deepEqual(t, [...t].sort((a, b) => a - b)); assert.ok(t.at(-1) < NOON + 9000); }
  assert.equal(calls(sys.bart, station('bart', 'MacArthur')), 'BART Orange, Red and Yellow lines'); assert.equal(board(sys.bart, station('bart', 'Antioch'), NOON).length, 1);
});

test('late in the evening the board goes on to the morning', () => {
  const i = station('caltrain', 'Palo Alto'), t = NOON + 11.9 * 3600, rows = board(sys.caltrain, i, t).flatMap(g => g.rows); assert.ok(rows.length); assert.match(String(stationCard({ sys: sys.caltrain, i, others: [] }, { t, alerts: [] }).main), /by the timetable/);
  assert.ok(board(sys.caltrain, i, t + 3 * 3600).flatMap(g => g.rows).length, 'at three in the morning too');
});

test('a scenic ride is one that is out now, and the first one heads for the skyline', () => {
  const runs = Object.values(sys).flatMap(s => out(runsOn(s, NOON), NOON)), city = [-122.398, 37.79];
  for (let n = 0; n < 20; n++) {
    const r = scenic(runs, NOON, null, n % 2), then = where(r, NOON + 180), far = d => hav(along(r.track, d).p, city); assert.ok(runs.includes(r)); assert.ok(far(then) < far(where(r, NOON)), `${r.key} goes the other way`); // three minutes later it is nearer
    const next = scenic(runs, NOON, r, n % 2); assert.ok(runs.includes(next) && next !== r);
  }
  assert.equal(scenic([], NOON, null, false), null); const far = runs.find(r => r.sys.key === 'vta' && r.A[r.A.length - 1] > NOON + 1200); assert.ok(scenic([far], NOON, null, false) === far); // nothing better is out
});

const plainly = h => String(h).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), at = (ymd, h, m = 0) => dayOf(ymd).zero + h * 3600 + m * 60;
const says = (key, name, t, more = {}) => plainly(stationCard({ sys: sys[key], i: station(key, name), others: [] }, { t, alerts: [], ...more }).main);

test('the last boat of the evening is called the last, not followed by tomorrow\'s first', () => {
  assert.match(says('ferry', 'Sausalito', at('20261229', 18, 5)), /SF Ferry Building .*25 min last one tonight/); assert.match(says('ferry', 'Sausalito', at('20261229', 21)), /tomorrow/);
  assert.match(says('bart', 'Pittsburg / Bay Point', at('20261229', 23, 50)), /last one tonight/); assert.doesNotMatch(says('bart', 'Pittsburg / Bay Point', at('20261229', 23, 50)), /then 5:/);
  assert.match(says('amtrak', 'Salinas', at('20261229', 10)), /last one today/);
});

test('trains that go on beyond the map are on the board, each on its own side', () => {
  const groups = board(sys.amtrak, station('amtrak', 'Stockton'), at('20261229', 9)); assert.equal(groups.length, 2); assert.ok(groups.some(g => g.rows.length === 1 && g.rows[0].to === 'Bakersfield'));
  const run = runsOn(sys.amtrak, at('20261229', 12)).find(r => r.trip[1] === '710' && r.ymd === '20261229'), n = run.D.length - 1;
  assert.deepEqual([doing(run, run.A[n] + 5).what, doing(run, run.D[n] + 5).what, doing(run, run.D[n] + 5).name], ['Standing at', 'Gone on to', 'Bakersfield']);
});

test('a canceled train counts down to nothing', () => {
  const t = NOON, run = plan({ ...out(runsOn(sys.bart, t), t)[0], A: null, D: null }, { cancelled: true, stops: [] }), card = trainCard(run, { t, replay: false, out: false });
  assert.match(plainly(card.top), /This train is Canceled Not running\./); assert.doesNotMatch(plainly(card.top), /min/); assert.equal((String(card.main).match(/<s>/g) || []).length, run.D.length); assert.equal((String(card.main).match(/tabindex="0"/g) || []).length, 1); assert.doesNotMatch(inWords(run, t, false), /Next stop/);
});

test('whose timetable has ended, and only whose', () => {
  const t = at('20270112', 12); assert.match(says('ferry', 'Sausalito', t), /timetable that ended Sat, Jan 9/); assert.doesNotMatch(says('ferry', 'Vallejo', t), /ended/); assert.match(says('ferry', 'SF Ferry Building', t), /Golden Gate Ferry: timetable that ended/);
  const boat = (from, day) => truth(runsOn(sys.ferry, day).find(r => sys.ferry.stations[r.pat.stops[0]][0] === from), day, true).rest; assert.match(boat('Sausalito', t), /repeats its last week/); assert.equal(boat('Vallejo', t), '');
  assert.match(says('amtrak', 'Davis', at('20261218', 12)), /timetable that starts Sun, Dec 20/);
  assert.match(says('ferry', 'Sausalito', at('20280112', 12)), /timetable that ended Sat, Jan 9, 2027/); // a year without a refresh
});

test('live is only said of now', () => {
  const { bart } = sys, t = NOON, i = station('bart', 'MacArthur'), r = board(bart, i, t)[0].rows[0].trains[0].run; bart.live = { time: t, source: 'BART', trips: new Map([[r.trip[0], { late: 300, date: r.ymd }]]) }; apply(bart);
  assert.match(says('bart', 'MacArthur', t), /live , 5 min late/); assert.doesNotMatch(says('bart', 'MacArthur', t, { replay: true }), /live/); assert.match(says('bart', 'MacArthur', t, { replay: true, today: r.ymd }), /timetable and latest reports.*5 min late/); assert.match(says('bart', 'MacArthur', t, { replay: true, today: '20261224' }), /BART by the timetable/); bart.live = null; apply(bart);
});

test('a card says which day and hour it shows, when that is not now', () => {
  const run = out(runsOn(sys.caltrain, NOON), NOON)[0], sub = today => String(trainCard(run, { t: NOON, replay: true, out: true, today }).sub);
  assert.match(says('caltrain', 'Palo Alto', NOON, { replay: true, today: '20261222' }), /^At 12:30 PM, the time on the map/); assert.match(says('caltrain', 'Palo Alto', NOON, { replay: true, today: '20261228' }), /^At 12:30 PM on Tue, Dec 22, the time on the map/); assert.doesNotMatch(says('caltrain', 'Palo Alto', NOON, { today: '20261222' }), /time on the map/);
  assert.match(sub('20261228'), /, on Tue, Dec 22$/); assert.doesNotMatch(sub('20261222'), /Dec/); assert.match(plainly(rideBar(run, NOON, ['12:30 PM', 'Dec 22, 60×'])), /12:30 PM ?, ?Dec 22, 60×/); assert.doesNotMatch(plainly(rideBar(run, NOON, '')), /Dec/);
  const t = at('20261230', 0, 24), late = out(runsOn(sys.muni, t), t), young = late.find(r => r.D[0] >= at('20261230', 0)), old = late.find(r => r.D[0] < at('20261230', 0)), said = (r, o) => String(trainCard(r, { t, today: '20261230', out: true, ...o }).sub); // after midnight the timetable still counts to the day before
  assert.ok(young.ymd === '20261229' && old); for (const r of [young, old]) assert.doesNotMatch(said(r, { replay: false }), /Dec/); assert.doesNotMatch(said(young, { replay: true }), /Dec/); assert.match(said(old, { replay: true }), /, on Tue, Dec 29$/);
});

test('a planned trip names the notices that matter to it, and no others', () => {
  let list = []; const at = name => ({ sys: sys.bart, i: station('bart', name) }), id = name => [sys.bart.stations[station('bart', name)][3]], trip = tripPlanner({ systems: () => [sys.bart], now: () => ({ t: NOON, live: true, real: NOON }), alerts: () => list, near: () => null, recent: () => [], here: null, chosen() {}, changed() {}, typing() {}, keyed: () => false, share: true });
  trip.start({ from: at('SFO'), to: at('Embarcadero'), when: 'leave', at: NOON }); assert.doesNotMatch(plainly(trip.card().main), /notice/i);
  list = [['delay', 'Trouble at Daly City', id('Daly City')], ['delay', 'Trouble at Fremont', id('Fremont')], ['elevator', 'Elevator out at Embarcadero', id('Embarcadero')], ['elevator', 'Elevator out at Daly City', id('Daly City')], ['delay', 'Trouble everywhere', []], ['notice', 'New hats', []]].map(([kind, title, stations]) => ({ kind, title, stations }));
  const text = plainly(trip.card().main); for (const s of ['Trouble at Daly City', 'Elevator out at Embarcadero', 'Trouble everywhere', '3 notices']) assert.ok(text.includes(s), s); for (const s of ['Fremont', 'Elevator out at Daly City', 'hats', 'right now']) assert.ok(!text.includes(s), s);
  trip.start({ from: at('SFO'), to: at('Embarcadero'), when: 'leave', at: NOON + 86400 }); assert.match(plainly(trip.card().main), /Notice, right now/);
});

test('on the map the city keeps its name, and its Caltrain station says what it is', () => {
  const every = Object.values(sys), list = marks(bundles(every), every), called = names(list).features.map(f => f.properties), towns = places(JSON.parse(text('scenery/places.json')), list).features.map(f => f.properties.name);
  assert.ok(towns.includes('San Francisco')); assert.ok(!called.some(p => p.name === 'San Francisco'));
  assert.deepEqual(called.filter(p => p.name === 'San Francisco Caltrain').map(p => [p.k, p.from]), [['caltrain', 11]]);
  assert.ok(!towns.includes('Sacramento'), 'a town whose station carries its name is not named twice');
});

test('a boat that goes round is signed with the places still ahead, and only the very last one is called the last', () => {
  const rows = (name, t) => board(sys.ferry, station('ferry', name), t).flatMap(g => g.rows), noon = at('20261229', 13), [back] = rows('Tiburon', noon); assert.equal(back.to, 'SF Ferry Building'); assert.equal(back.last, false);
  assert.match(says('ferry', 'Tiburon', noon), /SF Ferry Building .*15 min then 4:30/); assert.ok(rows('Angel Island', at('20261229', 11)).some(r => r.to === 'Tiburon and SF Ferry Building'));
  for (const s of Object.values(sys)) for (let i = 0; i < s.stations.length; i += 3) for (const h of [10, 19, 22]) for (const r of board(s, i, at('20261229', h)).flatMap(g => g.rows)) {
    const [d] = r.trains.filter(x => x.run.ymd <= r.trains[0].run.ymd).slice(-1), goal = d.run.pat.stops[d.run.pat.stops.length - 1]; if (!r.last || d.run.pat.on || goal === i) continue;
    const more = departures(s, i, d.dep + 1, 2000).filter(x => x.run.ymd <= d.run.ymd && x.run.pat.stops.indexOf(goal, x.k + 1) > 0); assert.equal(more.length, 0, `${s.stations[i][0]} to ${r.to} at ${h}: ${more.length} more`);
  }
});
