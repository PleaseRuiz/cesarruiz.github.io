// Finds stations by whatever people call them. Stations of several railroads at one place come back as one result.
import { hav } from './geo.js';
import { line } from './look.js';

const ORDINAL = 'zeroth first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'.split(' ');
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const SAME = new Map([['street', 'st'], ['saint', 'st'], ['avenue', 'ave'], ['av', 'ave'], ['and', ''], ['at', ''], ['the', ''], ['station', ''], ['stop', ''], ['pt', 'point'], ['mt', 'mount'], ['bldg', 'building'], ['intl', 'international'], ['ctr', 'center'], ['centre', 'center'], ['sq', 'square'], ['twentysecond', '22nd'], ['twentyfourth', '24th'], ...ORDINAL.map((w, n) => [w, nth(n)])]);

/** The words of a name in one common spelling: no accents, capitals or marks, "street" and "saint" as st, "sixteenth" as 16th. */
export function words(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’'`.]/g, '').replace(/twenty[ -](second|fourth)/g, 'twenty$1').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map(w => SAME.get(w) ?? w).filter(Boolean);
}

// What people say for a place whose sign says something else. Railroad, station id: other names, separated by |.
const CALLED = {
  bart: { SFIA: 'SFO Airport|SF Airport|San Francisco Airport|Airport', OAKL: 'Oakland Airport|OAK|Airport|International Airport', DBRK: 'Berkeley|Cal|UC Berkeley|Cal Berkeley|University of California|Berkeley Downtown|UC Campus', '12TH': 'Oakland|Downtown Oakland|Oakland Downtown|City Hall Oakland', '19TH': 'Uptown Oakland|Fox Theater|Paramount Theatre', MONT: 'Financial District|FiDi', POWL: 'Union Square|Downtown SF|Downtown San Francisco|Downtown', CIVC: 'City Hall|UN Plaza|Asian Art Museum|Opera House|Symphony Hall', EMBR: 'Downtown SF',
    MCAR: 'Temescal|Kaiser Oakland', COLS: 'Oakland Coliseum|Oracle Arena|Coliseum Stadium', WOAK: 'West Oakland', BERY: 'North San Jose|Berryessa San Jose', '16TH': 'Mission District', '24TH': 'Mission District', PHIL: 'Contra Costa Centre', WARM: 'South Fremont|Tesla', LAKE: 'Laney College|Oakland Chinatown', PCTR: 'Downtown Pittsburg', FTVL: 'Fruitvale Village', DUBL: 'East Dublin', BALB: 'City College' },
  caltrain: { san_francisco: 'SF|San Francisco|SF Caltrain|Caltrain SF|4th Townsend|SoMa', sj_diridon: 'San Jose|Downtown San Jose|Downtown SJ|SJ|SAP Center|Shark Tank|Diridon', palo_alto: 'Stanford|Stanford University', '22nd_street': 'Dogpatch|Potrero', santa_clara: 'Santa Clara University|SCU', college_park: 'Bellarmine', hillsdale: 'Hillsdale Mall', california_ave: 'Cal Ave', san_mateo: 'Downtown San Mateo', south_sf: 'SSF', redwood_city: 'RWC' },
  smart: { 3478099: 'Railroad Square|Santa Rosa', 3478102: 'Petaluma', 3478104: 'Novato', 3478094: 'STS|Santa Rosa Airport|Sonoma Airport|Airport', 3478107: 'San Rafael Transit Center|Downtown San Rafael' },
  amtrak: { OKJ: 'Jack London Square|Oakland Jack London', SJC: 'San Jose Diridon|Diridon', SAC: 'Sac|Sacramento Valley|Sac Valley', DAV: 'UC Davis', GAC: 'Levi\'s Stadium Amtrak|49ers Amtrak', OAC: 'Oakland Coliseum|Oakland Airport', BKY: '4th Street Berkeley|University Ave Berkeley', EMY: 'Emeryville Amtrak', MTZ: 'Martinez Amtrak', FFV: 'Vacaville|Fairfield', SUI: 'Fairfield|Suisun City' },
  ferry: { SFFT: 'Ferry Building|SF Ferry|San Francisco Ferry|Embarcadero Ferry|Pier 1', 7209: 'Oakland Ferry|Jack London Square Ferry|Jack London', 7208: 'Alameda Ferry|Alameda', 7207: 'Alameda Point|Alameda|Seaplane', 7206: 'Bay Farm|Alameda', LFT: 'Larkspur Landing|Larkspur Ferry', 7212: 'Vallejo Ferry|Napa', 7211: 'Craneway|Rosie the Riveter', AIFT: 'Angel Island State Park', 7205: 'Oyster Point|SSF Ferry', SFT: 'Sausalito Ferry', TFT: 'Tiburon Ferry' },
  vta: { PS_METR: 'SJC|SJC Airport|San Jose Airport|Mineta|Airport', PS_GRAM: 'Levi\'s Stadium|49ers|Great America Park', PS_DIRD: 'SAP Center|San Jose Diridon|Shark Tank', 4748: 'Downtown San Jose|San Jose State|SJSU', 4747: 'Downtown San Jose|San Jose State|SJSU', PS_CONV: 'San Jose Convention Center', PS_NASA: 'NASA Ames', PS_MVTC: 'Downtown Mountain View|Castro Street' },
  muni: { 'King & 2nd': 'Ballpark|Oracle Park|Giants Ballpark|ATT Park|2nd King', '4th & King': 'Caltrain|4th King Caltrain', 'Chase Center / UCSF': 'Warriors Arena|Mission Bay|UCSF Mission Bay|Arena|Chase', 'Yerba Buena / Moscone': 'Moscone Center|SFMOMA|Museum of Modern Art|4th Folsom', 'Union Square': 'Market Street|Union Square Market St', 'Chinatown (Rose Pak)': 'Chinatown|Washington Stockton|North Beach', 'Embarcadero & Stockton': 'Pier 39', 'Embarcadero & Bay': 'Alcatraz|Pier 33|Alcatraz Ferry', 'Embarcadero & Green': 'Exploratorium|Pier 15', "Fisherman's Wharf": 'Pier 45|Jones Beach', 'Hyde & Beach': 'Ghirardelli|Aquatic Park|Maritime Museum', 'Hyde & Lombard': 'Lombard Street|Crooked Street', '9th Ave & Irving': 'Golden Gate Park|Inner Sunset|Academy of Sciences|de Young', 'Carl & Hillway Ave': 'UCSF Parnassus|UCSF Hospital', 'Carl & Cole': 'Cole Valley|Haight Street', 'Church & 18th': 'Dolores Park|Mission Dolores', '20th St': 'Dolores Park', Castro: 'Castro Theater', 'Market & Church': 'Safeway', 'SF Zoo': 'San Francisco Zoo|46th Wawona', 'SF State': 'SFSU|San Francisco State University', Stonestown: 'Stonestown Galleria|20th Winston', 'UCSF Medical Center': 'Mission Bay Hospital', '3rd & 20th': 'Dogpatch', 'Ocean Beach': 'Judah La Playa|The Beach', 'Forest Hill': 'Laguna Honda', 'City College': 'CCSF', 'Powell & Market': 'Cable Car Turnaround|Cable Cars|Cable Car', 'California & Drumm': 'Cable Car' },
};

// Railroads by the names people type, alone or with a station's: "fruitvale bart". The last two say only that no bus is meant.
const RAILROAD = new Map([['bart', 'bart'], ['caltrain', 'caltrain'], ['smart', 'smart'], ['amtrak', 'amtrak'], ['muni', 'muni'], ['vta', 'vta'], ['ferry', 'ferry'], ['ferries', 'ferry'], ['boat', 'ferry'], ['boats', 'ferry'], ['train', ''], ['trains', '']]);
/** Whether a text names no place, only a railroad or two. */
export const railroads = text => { const q = words(text); return q.length > 0 && q.every(w => RAILROAD.has(w)); };
const HALF = [...RAILROAD.keys(), ...SAME.keys(), 'to', 'from']; // words that say nothing about the place, so one of them half typed must not hide it

// Words that begin a question and name no place.
const FILL = new Set('a the to i we me my us how do does can could should want need is are it there when what which next best fastest quickest cheapest way take taking go going get getting ride riding walk walking bus trip travel directions direction route by on via catch'.split(' '));
const plain = s => { const l = (s || '').trim().split(/\s+/); while (l.length && (!l[0] || FILL.has(l[0].toLowerCase()))) l.shift(); return l.join(' '); };
/** What a line like "fruitvale to sfo", "how do I get to SFO from Fruitvale" or "ferry to Sausalito" asks for: { start, goal, by: the railroad meant, from: whether it says "from" }. */
export function wish(text) {
  const s = text.trim().replace(/\s+(to|from)$/i, ''); let m, lead = '', start = '', goal = '', from = true;
  if ((m = /^(?:(.*?)\s+)?to\s+(.+?)\s+from\s+(.+)$/i.exec(s))) [, lead, goal, start] = m;
  else if ((m = /^(?:(.*?)\s+)?from\s+(.+?)\s+to\s+(.+)$/i.exec(s))) [, lead, start, goal] = m;
  else if ((m = /^(?:(.*)\s+)?to\s+(.+)$/i.exec(s))) { [, lead, goal] = m; from = false; }
  else if ((m = /^(?:(.*?)\s+)?from\s+(.+)$/i.exec(s))) { [, lead, start] = m; if (plain(lead) && !railroads(plain(lead))) { goal = lead; lead = ''; } }
  else { start = s; from = false; }
  lead = plain(lead); const by = railroads(lead) ? lead : ''; return { start: start || (by ? '' : lead), goal: goal.trim(), by, from };
}

// What stands on the map though no train stops there: other names, the place, how near and from which side it looks well, and whether one can walk to it.
const SIGHTS = [['Golden Gate Bridge', 'GG Bridge', -122.4785, 37.8198, 13.6, -70], ['Bay Bridge', 'San Francisco Oakland Bay Bridge|Treasure Island|Yerba Buena Island', -122.3685, 37.8095, 13, -115], ['Richmond-San Rafael Bridge', '', -122.442, 37.9348, 13, -20], ['San Mateo Bridge', 'San Mateo Hayward Bridge', -122.21, 37.5982, 12.6, 0],
  ['Dumbarton Bridge', '', -122.1172, 37.5068, 13.2, 0], ['Carquinez Bridge', '', -122.2259, 38.061, 14, 60], ['Benicia Bridge', 'Benicia Martinez Bridge', -122.1228, 38.041, 13.8, 60], ['Antioch Bridge', '', -121.7516, 38.0297, 13.4, 60], ['Sutro Tower', 'Twin Peaks', -122.4529, 37.7552, 14.6, 35], ['Transamerica Pyramid', '', -122.4028, 37.7952, 15.4, 30, true],
  ['Salesforce Tower', 'Salesforce Park|Salesforce Transit Center|Transbay Terminal|Transbay Transit Center', -122.3969, 37.7898, 15.2, -30, true], ['Coit Tower', 'Telegraph Hill', -122.4058, 37.8024, 15.6, 20, true], ['Campanile', 'Sather Tower', -122.2578, 37.8721, 15.6, 60, true]].map(([name, also, lng, lat, zoom, turn, walk = false]) => ({ name, at: [lng, lat], zoom, turn, walk, ways: [name, ...also.split('|')].filter(Boolean).map((n, i) => [words(n), i && .25]) }));

const FIRST = ['bart', 'caltrain', 'smart', 'amtrak', 'ferry', 'vta', 'muni']; // whose name stands for a place they share, and who comes first among equals

let kept = null;
function index(systems) {
  const list = [...systems.values()]; if (kept?.list.length === list.length && kept.list.every((s, i) => s === list[i])) return kept.all;
  const all = list.flatMap(sys => sys.stations.map((s, i) => {
    const order = FIRST.indexOf(sys.key);
    const names = [s[0], s[5]].filter(Boolean), called = CALLED[sys.key]?.[sys.key === 'muni' ? s[0] : s[3]]?.split('|') || [];
    if (/san francisco/i.test(names.join())) called.push(names[0].replace(/south san francisco/i, 'SSF').replace(/san francisco/i, 'SF')); if (/^san jose/i.test(names[0])) called.push(names[0].replace(/san jose/i, 'SJ'));
    return { sys, i, name: s[0], p: [s[1], s[2]], rank: s[4], order, ways: [...names.map(n => [words(n), 0]), ...called.map(n => [words(n), .25, n])], of: new Set([sys.key, words(sys.look.name).join(' '), { muni: 'muni metro', vta: 'light rail' }[sys.key]]), group: null };
  }));
  let from = 0; // the lines that call at each, by the names people use: 'yellow line', 'n judah', 'capitol corridor'
  for (const sys of list) { if (!['ferry', 'caltrain'].includes(sys.key)) for (const p of sys.patterns) { const l = line(sys, p.route), n = words(l.name); if (!/^Event/.test(l.id)) for (const i of p.stops) for (const x of [n, [...words(l.id), 'line'], n.slice(0, 2)]) if (x.length > 1) all[from + i].of.add(x.join(' ')); } from += sys.stations.length; }
  // One place: stations within 200 m of each other, or a little further apart under the same name. Corners count only under the same name.
  for (const a of all) {
    if (!a.group) a.group = [a];
    for (const b of all) if (b.group !== a.group && Math.abs(a.p[1] - b.p[1]) < .004) {
      const m = hav(a.p, b.p), alike = m < 400 && [...a.ways[0][0]].sort().join() === [...b.ways[0][0]].sort().join();
      if (alike || (m < 200 && a.rank < 2 && b.rank < 2)) { const g = b.group || [b]; a.group.push(...g); for (const x of g) x.group = a.group; }
    }
  }
  kept = { list, all }; return all;
}

/** Slips of the finger between two words, counting two letters swapped as one; gives up beyond `most`. With `start`, b may go on after a ends. */
function slips(a, b, most, start) {
  if (Math.abs(a.length - b.length) > most && !(start && b.length > a.length)) return most + 1;
  let two = [], one = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(one[j] + 1, row[j - 1] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], two[j - 2] + 1);
      low = Math.min(low, row[j]);
    }
    if (low > most) return most + 1; two = one; one = row;
  }
  return start ? Math.min(...one) : one[b.length];
}

const PLAIN = new Set(['caltrain', 'amtrak', 'smart', 'ferry', 'terminal', 'landing', 'dock', 'ca', 'ace']); // in many official names: they count only when typed in full

// How badly a typed word fits a word of a name: 0 the same, up to 2; Infinity not at all.
function fit(q, w, strict) {
  if (q === w) return 0; if (PLAIN.has(w)) return Infinity; if (w.startsWith(q)) return .15 + .25 * (1 - q.length / w.length);
  if (/^\d+$/.test(q) || q.length < 4 || strict) return Infinity;
  const most = q.length > 7 ? 2 : 1, n = Math.min(slips(q, w, most, false), slips(q, w, most, true) + .3); return n > most + .3 || q[0] !== w[0] && n > 1 ? Infinity : .7 + .5 * n;
}

function score(q, way, strict) {
  const [name, extra] = way, used = new Set(); let sum = extra;
  for (const [n, x] of q.entries()) {
    let best = Infinity, at = -1; name.forEach((w, j) => { if (used.has(j)) return; const f = fit(x, w, strict) + (j === n ? 0 : .06); if (f < best) { best = f; at = j; } });
    if (best === Infinity) { sum = Infinity; break; } used.add(at); sum += best;
  }
  name.forEach((w, j) => { if (!used.has(j)) sum += PLAIN.has(w) ? .02 : .17; });
  if (extra && used.size === name.length) sum += .05 - extra; // another name typed in full is as good as the name on the sign
  const a = q.join(''); if (a.length > 3) name.forEach((_, j) => { const b = name.slice(j).join(''); if (b.startsWith(a)) sum = Math.min(sum, extra + .1 + .08 * j + .3 * (1 - a.length / b.length)); }); // "delnorte", "mac arthur"
  return sum;
}

/** The other name by which a place was found, when its own does not say why: { by } the longest that fits. */
function also(e, q, strict) {
  if (score(q, e.ways[0], strict) < Infinity) return null; const [by] = e.ways.filter(w => w[2] && score(q, w, strict) < Infinity).map(w => w[2]).sort((a, b) => b.length - a.length); return by && { by };
}

/** The stations that best fit the text, best first. near: [lon, lat] puts closer ones first among equals; with no text it lists what is closest. by: another name than the sign's, by which one was found; loose: found only by forgiving slips. */
export function search(systems, text, { near = null, max = 8 } = {}) {
  const q = words(text || ''), all = index(systems), found = [], line = all.filter(e => e.of.has(q.join(' '))), rest = q.filter(w => !RAILROAD.has(w)), half = q.length > 1 && HALF.some(w => w.startsWith(q[q.length - 1])) ? q.slice(0, -1).filter(w => !RAILROAD.has(w)) : [], own = q.map(w => RAILROAD.get(w)).find(Boolean); let typed = null, exact = true;
  if (!q.length || line.length) { // the closest; of a railroad or a line whose name was typed, when no place is given, the best known first
    if (!q.length && !near) return []; for (const e of q.length ? line : all) found.push([hav(near || [-122.27, 37.81], e.p) * (e.rank > 1 ? 1.5 : 1) + (near ? 0 : e.rank * 1e6), e]);
  } else for (const [q1, strict] of [[q, true], [rest, true], [half, true], [q, false], [rest, false]]) { // as typed; without "BART"; without a last word that is only half typed; and forgiving slips only when none of these fits
    if (!q1.length || (q1 === rest && rest.length === q.length)) continue;
    for (const e of all) { const s = Math.min(...e.ways.map(w => score(q1, w, strict))); if (s < Infinity) found.push([s + [0, .06, .5][e.rank] + e.order * .025 + (near ? Math.min(.6, hav(near, e.p) / 1e5) : 0) + (q1 === rest && own && !e.group.some(x => x.sys.key === own) ? 9 : 0), e]); }
    if (found.length) { typed = q1; exact = strict; break; }
  }
  found.sort((a, b) => a[0] - b[0]); const done = new Set(), out = [];
  for (const [s, e] of found) {
    if (done.has(e.group) || (q.length && !line.length && s > found[0][0] + 1.6)) continue; done.add(e.group);
    const main = found.filter(f => f[1].group === e.group && f[0] < s + .15).reduce((a, f) => f[1].order < a.order ? f[1] : a, e); // the larger railroad's name for a place they share
    out.push({ sys: main.sys, i: main.i, name: main.name, ...typed && also(e, typed, exact), ...!exact && { loose: true }, others: e.group.filter(x => x !== main).sort((a, b) => a.order - b.order).map(x => ({ sys: x.sys, i: x.i })) }); if (out.length >= max) break;
  }
  return out;
}

/** Sights that fit the text, best first: [{ name, at: [lon, lat], zoom, turn, walk, loose }]. */
export function sights(text) {
  const q = words(text || ''); if (!q.length) return []; const fit = strict => SIGHTS.map(e => [Math.min(...e.ways.map(w => score(q, w, strict))), e]).filter(x => x[0] < Infinity).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  const l = fit(true); return l.length ? l : fit(false).map(e => ({ ...e, loose: true }));
}
