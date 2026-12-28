// Finds stations by whatever people call them. Stations of several railroads at one place come back as one result.
import { hav } from './geo.js';

const ORDINAL = 'zeroth first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'.split(' ');
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const SAME = new Map([['street', 'st'], ['saint', 'st'], ['avenue', 'ave'], ['av', 'ave'], ['and', ''], ['at', ''], ['the', ''], ['station', ''], ['stop', ''], ['pt', 'point'], ['mt', 'mount'], ['bldg', 'building'], ['intl', 'international'], ['ctr', 'center'], ['centre', 'center'], ['sq', 'square'], ['twentysecond', '22nd'], ['twentyfourth', '24th'], ...ORDINAL.map((w, n) => [w, nth(n)])]);

/** The words of a name in one common spelling: no accents, capitals or marks, "street" and "saint" as st, "sixteenth" as 16th. */
export function words(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’'`.]/g, '').replace(/twenty[ -](second|fourth)/g, 'twenty$1').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map(w => SAME.get(w) ?? w).filter(Boolean);
}

// What people say for a place whose sign says something else. Railroad, station id: other names, separated by |.
const CALLED = {
  bart: { SFIA: 'sfo airport|sf airport|san francisco airport|airport', OAKL: 'oakland airport|oak|airport|international airport', DBRK: 'berkeley|cal|uc berkeley|cal berkeley|university of california|berkeley downtown|campus', '12TH': 'oakland|downtown oakland|oakland downtown|city hall oakland', '19TH': 'uptown oakland|fox theater|paramount', MONT: 'financial district|fidi', POWL: 'union square|downtown sf|downtown san francisco', CIVC: 'city hall|un plaza|asian art museum|opera|symphony', EMBR: 'downtown sf',
    MCAR: 'temescal|kaiser oakland', COLS: 'oakland coliseum|oracle arena|stadium', WOAK: 'west oakland', BERY: 'north san jose|berryessa san jose', '16TH': 'mission district', '24TH': 'mission district', PHIL: 'contra costa centre', WARM: 'south fremont|tesla', LAKE: 'laney college|oakland chinatown', PCTR: 'downtown pittsburg', FTVL: 'fruitvale village', DUBL: 'east dublin', BALB: 'city college' },
  caltrain: { san_francisco: 'sf|san francisco|sf caltrain|caltrain sf|4th townsend|soma', sj_diridon: 'san jose|downtown san jose|downtown sj|sj|sap center|shark tank|diridon', palo_alto: 'stanford|stanford university', '22nd_street': 'dogpatch|potrero', santa_clara: 'santa clara university|scu', college_park: 'bellarmine', hillsdale: 'hillsdale mall', california_ave: 'cal ave', san_mateo: 'downtown san mateo', south_sf: 'ssf', redwood_city: 'rwc' },
  smart: { 3478099: 'railroad square|santa rosa', 3478102: 'petaluma', 3478104: 'novato', 3478094: 'sts|santa rosa airport|sonoma airport|airport', 3478107: 'san rafael transit center|downtown san rafael' },
  amtrak: { OKJ: 'jack london square|oakland jack london', SJC: 'san jose diridon|diridon', SAC: 'sac|sacramento valley|sac valley', DAV: 'uc davis', GAC: 'levis stadium amtrak|49ers amtrak', OAC: 'oakland coliseum|oakland airport', BKY: '4th street berkeley|university ave berkeley', EMY: 'emeryville amtrak', MTZ: 'martinez amtrak', FFV: 'vacaville|fairfield', SUI: 'fairfield|suisun city' },
  ferry: { SFFT: 'ferry building|sf ferry|san francisco ferry|embarcadero ferry|pier 1', 7209: 'oakland ferry|jack london square ferry|jack london', 7208: 'alameda ferry|alameda', 7207: 'alameda point|alameda|seaplane', 7206: 'bay farm|alameda', LFT: 'larkspur landing|larkspur ferry', 7212: 'vallejo ferry|napa', 7211: 'craneway|rosie the riveter', AIFT: 'angel island state park', 7205: 'oyster point|ssf ferry', SFT: 'sausalito ferry', TFT: 'tiburon ferry' },
  vta: { PS_METR: 'sjc|san jose airport|mineta|airport', PS_GRAM: 'levis stadium|49ers|great america park', PS_DIRD: 'sap center|san jose diridon|shark tank', 4748: 'downtown san jose|san jose state|sjsu', 4747: 'downtown san jose|san jose state|sjsu', PS_CONV: 'san jose convention center', PS_NASA: 'nasa ames', PS_MVTC: 'downtown mountain view|castro street' },
  muni: { 'King & 2nd': 'ballpark|oracle park|giants|att park|2nd king', '4th & King': 'caltrain|4th king caltrain', 'Chase Center / UCSF': 'warriors|mission bay|arena|chase', 'Yerba Buena / Moscone': 'moscone center|sfmoma|museum of modern art|4th folsom', 'Union Square': 'market street|union square market st', 'Chinatown (Rose Pak)': 'chinatown|washington stockton', 'Embarcadero & Stockton': 'pier 39', 'Embarcadero & Bay': 'alcatraz|pier 33|alcatraz ferry', 'Embarcadero & Green': 'exploratorium|pier 15', "Fisherman's Wharf": 'pier 45|jones beach', 'Hyde & Beach': 'ghirardelli|aquatic park|maritime', 'Hyde & Lombard': 'lombard street|crooked street', '9th Ave & Irving': 'golden gate park|inner sunset|academy of sciences|de young', 'Carl & Hillway Ave': 'ucsf parnassus|ucsf hospital', 'Carl & Cole': 'cole valley|haight', 'Church & 18th': 'dolores park|mission dolores', '20th St': 'dolores park', Castro: 'castro theater', 'Market & Church': 'safeway', 'SF Zoo': 'san francisco zoo|46th wawona', 'SF State': 'sfsu|san francisco state university', Stonestown: 'stonestown galleria|20th winston', 'UCSF Medical Center': 'mission bay hospital', '3rd & 20th': 'dogpatch', 'Ocean Beach': 'judah la playa|the beach', 'Forest Hill': 'laguna honda', 'City College': 'ccsf', 'Powell & Market': 'cable car turnaround|cable cars|cable car', 'California & Drumm': 'cable car' },
};

const FIRST = ['bart', 'caltrain', 'smart', 'amtrak', 'ferry', 'vta', 'muni']; // whose name stands for a place they share, and who comes first among equals

let kept = null;
function index(systems) {
  const list = [...systems.values()]; if (kept?.list.length === list.length && kept.list.every((s, i) => s === list[i])) return kept.all;
  const all = list.flatMap(sys => sys.stations.map((s, i) => {
    const order = FIRST.indexOf(sys.key);
    const names = [s[0], s[5]].filter(Boolean), called = CALLED[sys.key]?.[sys.key === 'muni' ? s[0] : s[3]]?.split('|') || [];
    if (/san francisco/i.test(names.join())) called.push(names[0].replace(/south san francisco/i, 'ssf').replace(/san francisco/i, 'sf')); if (/^san jose/i.test(names[0])) called.push(names[0].replace(/san jose/i, 'sj'));
    return { sys, i, name: s[0], p: [s[1], s[2]], rank: s[4], order, ways: [...names.map(n => [words(n), 0]), ...called.map(n => [words(n), .25])], group: null };
  }));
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

/** The stations that best fit the text, best first. near: [lon, lat] puts closer ones first among equals; with no text it lists what is closest. */
export function search(systems, text, { near = null, max = 8 } = {}) {
  const q = words(text || ''), all = index(systems), found = [];
  if (!q.length) { if (!near) return []; for (const e of all) found.push([hav(near, e.p) * (e.rank > 1 ? 1.5 : 1), e]); }
  else for (const strict of [true, false]) {
    for (const e of all) { const s = Math.min(...e.ways.map(w => score(q, w, strict))); if (s < Infinity) found.push([s + [0, .06, .5][e.rank] + e.order * .025 + (near ? Math.min(.6, hav(near, e.p) / 1e5) : 0), e]); }
    if (found.length) break; // forgive slips only when nothing fits as typed
  }
  found.sort((a, b) => a[0] - b[0]); const done = new Set(), out = [];
  for (const [s, e] of found) {
    if (done.has(e.group) || (q.length && s > found[0][0] + 1.6)) continue; done.add(e.group);
    const main = found.filter(f => f[1].group === e.group && f[0] < s + .15).reduce((a, f) => f[1].order < a.order ? f[1] : a, e); // the larger railroad's name for a place they share
    out.push({ sys: main.sys, i: main.i, name: main.name, others: e.group.filter(x => x !== main).sort((a, b) => a.order - b.order).map(x => ({ sys: x.sys, i: x.i })) }); if (out.length >= max) break;
  }
  return out;
}
