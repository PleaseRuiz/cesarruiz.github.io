// What people type, and the station they mean. Real station lists, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { all } from './frozen.js';
import { stations as offers } from '../ui/find.js';
import { search, sights, railroads, wish, words } from '../lib/search.js';

const S = all();
const first = (q, more) => { const r = search(S, q, more)[0]; return r ? `${r.sys.key} ${r.name}` : ''; };

const MEANT = {
  warm: 'bart Warm Springs', airport: 'bart SFO', sfo: 'bart SFO', oak: 'bart OAK Airport', 'oakland airport': 'bart OAK Airport', sjc: 'vta Metro/Airport', 'sf ferry': 'ferry SF Ferry Building', 'ferry building': 'ferry SF Ferry Building',
  'downtown sj': 'caltrain San Jose Diridon', sj: 'caltrain San Jose Diridon', 'san jose': 'caltrain San Jose Diridon', diridon: 'caltrain San Jose Diridon', cal: 'bart Downtown Berkeley', berkeley: 'bart Downtown Berkeley', berkley: 'bart Downtown Berkeley',
  ballpark: 'muni King & 2nd', zoo: 'muni SF Zoo', 16: 'bart 16th St Mission', sixteenth: 'bart 16th St Mission', '16th Street': 'bart 16th St Mission', 'Saint James': 'vta St James', 'twenty-second': 'caltrain 22nd Street', embarc: 'bart Embarcadero',
  macarther: 'bart MacArthur', 'mac arthur': 'bart MacArthur', delnorte: 'bart El Cerrito Del Norte', 'del norte': 'bart El Cerrito Del Norte', sf: 'caltrain San Francisco', 'san francisco': 'caltrain San Francisco', oakland: 'bart 12th St Oakland', 'downtown oakland': 'bart 12th St Oakland',
  'fishermans wharf': "muni Fisherman's Wharf", 'FISHERMAN’S': "muni Fisherman's Wharf", '4th and king': 'muni 4th & King', 'sf caltrain': 'caltrain San Francisco', stanford: 'caltrain Palo Alto', 'pier 39': 'muni Embarcadero & Stockton', 'jack london': 'ferry Jack London Square', 'levis stadium': 'vta Great America', dublin: 'bart Dublin / Pleasanton',
  pleasenton: 'bart Dublin / Pleasanton', 'mt view': 'caltrain Mountain View', 'mountain veiw': 'caltrain Mountain View', petaluma: 'smart Petaluma Downtown', 'santa rosa': 'smart Santa Rosa Downtown', sacramento: 'amtrak Sacramento', sausalito: 'ferry Sausalito', 'fruitvale bart': 'bart Fruitvale', 'embarcadero bart': 'bart Embarcadero', 'berkeley bart': 'bart Downtown Berkeley', 'palo alto caltrain': 'caltrain Palo Alto', 'caltrain palo alto': 'caltrain Palo Alto', 'bart sfo': 'bart SFO', 'frutvale bart': 'bart Fruitvale', 'ferry oakland': 'ferry Jack London Square', 'smart larkspur': 'smart Larkspur', 'emeryville amtrak': 'amtrak Emeryville', 'richmond ferry': 'ferry Richmond Ferry', 'light rail': 'vta Mountain View', millbrea: 'bart Millbrae', antoch: 'bart Antioch', downtown: 'bart Powell St', 'downtown berkeley': 'bart Downtown Berkeley', 'sjc airport': 'vta Metro/Airport', 'ucsf mission bay': 'muni Chase Center / UCSF', 'north beach': 'muni Chinatown (Rose Pak)', 'daly city': 'bart Daly City', 'half moon bay': '',
};

test('the first answer is the one people mean', () => {
  const wrong = Object.entries(MEANT).map(([q, want]) => [q, want, first(q)]).filter(([, want, got]) => got !== want); assert.deepEqual(wrong, []);
});

test('a second word that is only half typed never hides the place', () => {
  const half = { 'millbrae b': 'bart Millbrae', 'millbrae ba': 'bart Millbrae', 'embarcadero bar': 'bart Embarcadero', 'richmond ba': 'bart Richmond', 'powell street ba': 'bart Powell St', 'powell str': 'bart Powell St', '16th str': 'bart 16th St Mission', 'castro str': 'muni Castro', '4th a': 'caltrain San Francisco', 'fruitvale t': 'bart Fruitvale', 'palo alto cal': 'caltrain Palo Alto' };
  const wrong = Object.entries(half).map(([q, want]) => [q, want, first(q)]).filter(([, want, got]) => got !== want); assert.deepEqual(wrong, []);
  assert.match(search(S, 'embarcadero b').map(r => r.name).join(), /Embarcadero & B/, 'a street that begins so still comes'); assert.deepEqual(search(S, 'half moon b'), []);
});

test('what a line asks for: where from, where to, by what', () => {
  const says = (text, start, goal, by = '', from = false) => assert.deepEqual(wish(text), { start, goal, by, from }, text);
  says('fruitvale to sfo', 'fruitvale', 'sfo'); says('Fruitvale to ', 'Fruitvale', ''); says('to sfo', '', 'sfo'); says('ferry to sausalito', '', 'sausalito', 'ferry'); says('from fruitvale', 'fruitvale', '', '', true); says('from fruitvale to ', 'fruitvale', '', '', true);
  for (const s of ['how do i get to sfo', 'take me to sfo', 'go to sfo', 'me to sfo', 'directions to sfo', 'bus to sfo', 'way to sfo', 'how to get to sfo', 'I want to go to sfo']) says(s, '', 'sfo');
  for (const s of ['take bart to sfo', 'bart to sfo', 'by bart to sfo']) says(s, '', 'sfo', 'bart'); says('next train to sfo', '', 'sfo', 'train');
  for (const s of ['from fruitvale to sfo', 'how do i get from fruitvale to sfo', 'how do i get to sfo from fruitvale', 'sfo from fruitvale', 'get to sfo from fruitvale']) says(s, 'fruitvale', 'sfo', '', true); says('bart from fruitvale to sfo', 'fruitvale', 'sfo', 'bart', true); says('trains from fruitvale', 'fruitvale', '', 'trains', true);
  says('the ferry building', 'the ferry building', ''); says('bart', 'bart', ''); says('', '', ''); says('   ', '', '');
  for (const sys of S.values()) for (const [name] of sys.stations) { const w = wish(name); assert.ok(!w.goal && !w.from && w.start === name, name); } // no station's name is taken for a question
});

test('stations of several railroads at one place are one answer, and different places are not', () => {
  const both = q => { const r = search(S, q)[0]; return [r.sys.key, ...r.others.map(o => o.sys.key)].sort().join(); };
  assert.equal(both('millbrae'), 'bart,caltrain'); assert.equal(both('diridon'), 'amtrak,caltrain,vta'); assert.equal(both('embarcadero'), 'bart,muni'); assert.equal(both('mountain view'), 'caltrain,vta'); assert.equal(both('richmond'), 'amtrak,bart');
  assert.deepEqual(search(S, 'larkspur').map(r => r.sys.key).sort(), ['ferry', 'smart']); // 500 metres apart
  const santa = search(S, 'santa clara').map(r => r.sys.key); assert.ok(santa.includes('caltrain') && santa.includes('vta'));
});

test('a railroad or a line alone gives its stations, the closest first', () => {
  const all = (q, near) => search(S, q, { near }).map(r => [r, ...r.others]); for (const q of ['bart', 'caltrain', 'ferry', 'muni', 'vta', 'smart', 'amtrak']) { const l = all(q); assert.ok(l.length >= 5 && l.every(r => r.some(o => o.sys.key === q)), q); }
  assert.equal(first('bart', { near: [-122.224, 37.774] }), 'bart Fruitvale'); assert.ok(railroads('BART') && railroads('trains') && !railroads('bart sfo') && !railroads(''));
  const calls = (key, name, id) => { const sys = S.find(s => s.key === key), on = new Set(sys.patterns.filter(p => sys.routes[p.route][0].startsWith(id)).flatMap(p => p.stops)), l = search(S, name); assert.ok(l.length >= 5, name); for (const r of l) assert.ok([r, ...r.others].some(o => o.sys !== sys ? o.sys.key === 'vta' : on.has(o.i)), `${name}: ${r.name}`); };
  calls('bart', 'yellow line', 'Yellow'); calls('muni', 'n judah', 'N'); calls('muni', 'N line', 'N'); calls('muni', 'T Third', 'T'); calls('amtrak', 'capitol corridor', 'Capitol'); calls('bart', 'blue line', 'Blue');
});

test('sights without a station are found by the names people use, and only by those', () => {
  const names = q => sights(q).map(s => s.name); assert.deepEqual(names('golden gate bridge'), ['Golden Gate Bridge']); assert.deepEqual(names('Bay Bridge'), ['Bay Bridge']); assert.deepEqual(names('coit'), ['Coit Tower']); assert.deepEqual(names('salesforce'), ['Salesforce Tower']);
  for (const q of ['', 'fruitvale', 'sfo', 'san jose']) assert.deepEqual(names(q), [], q); assert.ok(sights('coit').every(s => s.walk && !s.loose) && sights('golden gate bridge').every(s => !s.walk));
  const says = q => offers(S, q, null, () => {}, 7, { see: () => {} }).map(o => /class="to">([^<]*)/.exec(String(o.body))[1]);
  assert.deepEqual(says('coit'), ['Coit Tower']); assert.deepEqual(says('golden gate').slice(0, 2), ['Golden Gate Bridge', '9th Ave &amp; Irving']); assert.equal(says('san mateo')[0], 'San Mateo'); assert.deepEqual(offers(S, 'coit', null, () => {}, 7).filter(o => /Coit/.test(String(o.body))), []);
  assert.match(String(offers(S, 'stanford', null, () => {})[0].body), /Palo Alto<\/b><small>For Stanford University\. Caltrain/); assert.doesNotMatch(String(offers(S, 'palo alto', null, () => {})[0].body), /For /); // why it is here, when its name does not say so
});

test('real stations come before street corners, and nearer places first', () => {
  assert.equal(first('church'), 'muni Church'); assert.equal(first('powell'), 'bart Powell St'); assert.equal(first('castro'), 'muni Castro');
  assert.equal(first('civic center', { near: [-121.9, 37.35] }), 'vta Civic Center'); assert.equal(first('civic center', { near: [-122.53, 38] }), 'smart Marin Civic Center'); assert.equal(first('civic center'), 'bart Civic Center');
  assert.equal(first('', { near: [-122.268, 37.87] }), 'bart Downtown Berkeley'); assert.deepEqual(search(S, ''), []);
});

test('every station can be found by its own name', () => {
  for (const sys of S) sys.stations.forEach((s, i) => {
    const r = search(S, s[0], { near: [s[1], s[2]] }), hit = r.some(x => (x.sys === sys && x.i === i) || x.others.some(o => o.sys === sys && o.i === i)); assert.ok(hit, `${sys.key} ${s[0]}`);
  });
});

test('odd input is harmless, and answers come at once', () => {
  for (const q of ['', '   ', '???', '<b>', '\\', '(', 'x'.repeat(500), '1', 'é', '🚆']) assert.ok(Array.isArray(search(S, q)));
  assert.deepEqual(words('Embarcádero & Saint Twenty-Second Street'), ['embarcadero', 'st', '22nd', 'st']);
  const list = Object.keys(MEANT), t = performance.now(); for (const q of list) search(S, q); const ms = (performance.now() - t) / list.length; assert.ok(ms < 15, `${ms} ms each`);
});

test('with nothing typed, the stations opened last come first, each once, and the other end of the trip is left out', () => {
  const systems = all(), at = (key, name) => { const [r] = search(systems, name, { max: 9 }).filter(r => r.sys.key === key); return r; }, millbrae = at('bart', 'Millbrae'), diridon = at('caltrain', 'San Jose Diridon'), took = [];
  const list = o => { took.length = 0; for (const x of offers(systems, '', [-122.387, 37.6], r => took.push(r.name || r.sys.stations[r.i][0]), 5, o)) x.go(); return [...took]; };
  const plain = list({}), first = list({ first: [diridon, millbrae] }); assert.equal(plain[0], 'Millbrae'); assert.deepEqual(first.slice(0, 2), ['San Jose Diridon', 'Millbrae']);
  assert.equal(first.length, 5); assert.equal(new Set(first).size, 5); assert.ok(!list({ first: [diridon, millbrae], not: r => r.sys === millbrae.sys && r.i === millbrae.i }).includes('Millbrae'));
});
