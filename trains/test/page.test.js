import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { system, runsOn, out } from '../lib/engine.js';
import { SYSTEMS } from '../lib/look.js';
import { html } from '../ui/dom.js';
import { band, until, truth } from '../ui/words.js';
import { trainCard, doing } from '../ui/train.js';
import { stationCard, board, calls } from '../ui/station.js';
import { noticesCard } from '../ui/notices.js';
import { scenic } from '../ui/bar.js';

const file = p => new URL('../' + p, import.meta.url), text = p => readFileSync(file(p), 'utf8');
const sys = Object.fromEntries(SYSTEMS.map(s => [s.key, system(s, JSON.parse(text(`data/${s.key}.json`)))])), NOON = 1797969600 + 30 * 60; // Tue, Dec 22, 2026, 12:30 PM
const station = (key, name) => sys[key].stations.findIndex(s => s[0] === name);

test('the page announces every module it will need, so that they load at once', () => {
  const need = new Set(), walk = p => { if (need.has(p)) return; need.add(p); for (const [, q] of text(p).matchAll(/^import .* from '(\.[^']+)'/gm)) walk(new URL(q, file(p)).pathname.split('/trains/').pop()); }; walk('app.js'); need.delete('app.js');
  assert.deepEqual([...text('index.html').matchAll(/rel="modulepreload" href="([^"]+)"/g)].map(m => m[1]).sort(), [...need].sort());
});

test('every file and every button the page names exists', () => {
  const page = text('index.html'), app = text('app.js'), ui = ['train', 'station', 'trip', 'notices', 'bar', 'plate'].map(f => text(`ui/${f}.js`)).join('');
  for (const [, p] of page.matchAll(/(?:href|src)="(?!http)([^"]+)"/g)) assert.ok(existsSync(file(p)), p);
  const known = app.slice(app.indexOf('const press = {'), app.indexOf("document.addEventListener('click'"));
  for (const [, name] of (page + ui).matchAll(/data-do="(\w+)"/g)) assert.match(known, new RegExp(`\\b${name}\\b`), name);
});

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

test('a scenic ride is one that is out now', () => {
  const runs = Object.values(sys).flatMap(s => out(runsOn(s, NOON), NOON)), spot = r => ({ p: r.track.line[r.track.line.length >> 1] });
  for (let n = 0; n < 20; n++) assert.ok(runs.includes(scenic(runs, spot, NOON, null, n % 2)));
  assert.equal(scenic([], spot, NOON, null, false), null);
});
