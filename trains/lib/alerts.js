// Service alerts: BART's delays and elevators, Caltrain's notices. Plain text only; the page must still escape it before it becomes HTML.
import { BART, BART_KEY, CALTRAIN } from '../settings.js';

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '–', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', eacute: 'é', bull: '·', middot: '·' };
const entity = (all, x) => { if (x[0] !== '#') return NAMED[x.toLowerCase()] ?? all; const n = /^#x/i.test(x) ? parseInt(x.slice(2), 16) : +x.slice(1); return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : ' '; };

/** Entities, tags and web boilerplate out; one line of text left. Unescaped twice, because these feeds sometimes escape twice. */
export function clean(s) {
  for (let i = 0; i < 2; i++) s = String(s ?? '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, entity).replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<\/?[a-z!][^>]*(>|$)/gi, ' ');
  const kept = s.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-Z0-9])/).filter(x => !/bart\.gov|sign up|download the .*app|follow us/i.test(x));
  return kept.join(' ').replace(/\s+([.,;:])/g, '$1').trim();
}

/** The stations a text names, as ids. Longest names first, so North Berkeley is not also Berkeley. "In the Richmond direction" names no place where anything is wrong. */
export function stationsIn(text, sys) {
  if (!sys) return [];
  const say = s => ` ${s.toLowerCase().replace(/&/g, ' and ').replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').replace(/\b(street|st)\b/g, ' ').replace(/\s+/g, ' ').trim()} `, names = [];
  for (const [name, , , id, , official] of sys.stations) for (const n of [name, official, ...name.split(' / '), ...(official || '').split(' / ')]) if (n && say(n).length > 4) names.push([say(n), id]);
  let t = say(text.replace(/\b(in|on|toward) the [^.,;]{3,60}? (directions?|lines?)\b/gi, ' ')); const found = new Map();
  for (const [n, id] of names.sort((a, b) => b[0].length - a[0].length)) {
    t = t.replace(new RegExp(`\\b${n.trim()}\\b(?! (direction|bound|line|train|platform))`, 'g'), (all, _, i) => { found.set(id, Math.min(i, found.get(id) ?? i)); return '_'.repeat(all.length); });
  }
  return [...found].sort((a, b) => a[1] - b[1]).map(f => f[0]);
}

const cdata = x => typeof x === 'string' ? x : x?.['#cdata-section'] ?? '';
const posted = s => { const m = /(\w{3}) (\d+) (\d{4}) (\d+):(\d+) ([AP])M P(.)T/.exec(s || ''); if (!m) return null; const mo = 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[1]) / 3; return Date.UTC(m[3], mo, m[2], m[4] % 12 + (m[6] === 'P' ? 12 : 0) + (m[7] === 'D' ? 7 : 8), m[5]) / 1000; };
const capital = s => s && s[0].toUpperCase() + s.slice(1);

/** A headline from the first words of a notice, and the full text only if it says more. */
function headline(text, otherwise) {
  const short = text.split(/(?<=[a-z0-9)])[.!?](?=\s|$)/)[0], first = short.length <= 90 ? short : short.split(/,? (?:due to|because|for riders|while|as crews) /)[0], title = capital((first.length <= 90 ? first : otherwise).replace(/[.!\s]+$/, ''));
  return { title, text: title.length + 2 >= text.length ? '' : text };
}

export function bartAlerts(json, sys) {
  const list = [], name = id => sys?.stations.find(s => s[3] === id)?.[0];
  for (const b of json.root.bsa || []) {
    const text = clean(cdata(b.description)), base = { key: 'bart', from: posted(b.posted), until: posted(b.expires) };
    if (!text || /^(there are )?no (delays?|elevators?)\b|all elevators are/i.test(text)) continue;
    if (/elevator/i.test(b.type) || /^there (is|are) (\d+|an?|one) elevators? out/i.test(text)) {
      const parts = [...text.matchAll(/\b([A-Z0-9]{4}):\s*([^;]+)/g)].filter(m => !sys || name(m[1]));
      parts.forEach(([, id, where], i) => list.push({ ...base, id: `bart-elevator-${id}-${i}`, kind: 'elevator', title: `Elevator out at ${name(id) || id}`, text: `Out of service: ${where.replace(/[.\s]+$/, '')}`, stations: [id] }));
      if (!parts.length) list.push({ ...base, id: `bart-${b['@id']}`, kind: 'elevator', ...headline(text, 'BART elevators out of service'), stations: stationsIn(text, sys) });
    } else {
      const kind = /delay|stop|held|major|recover|cancel|not running|closed|bus bridge/i.test(text) || b.type === 'EMERGENCY' ? 'delay' : 'notice';
      list.push({ ...base, id: `bart-${b['@id']}`, kind, ...headline(text, kind === 'delay' ? 'BART delays' : 'BART notice'), stations: stationsIn(text, sys) });
    }
  }
  return list;
}

export function caltrainAlerts(json, sys, now) {
  const list = [], words = t => clean((t?.Translation || []).find(x => !x.Language || /^en/i.test(x.Language))?.Text), ids = new Set(sys?.stations.map(s => s[3]));
  for (const { Id, Alert: a } of json) {
    const head = words(a?.HeaderText), body = words(a?.DescriptionText), text = (body || head).replace(/^Accessibility: /, ''); if (!text || /^no (delays?|alerts?)\b/i.test(text)) continue;
    const span = (a.ActivePeriod || []).find(p => !(p.End <= now)); if (a.ActivePeriod?.length && (!span || span.Start > now + 7 * 86400)) continue;
    const kind = /elevator/i.test(text) ? 'elevator' : /delay|\blate\b|single.track|cancel|\bheld\b|stopped|strike|suspend|bus bridge|not (running|stopping)/i.test(text) ? 'delay' : 'notice';
    let stations = [...new Set((a.InformedEntity || []).map(e => e.StopId).filter(Boolean))].filter(id => !sys || ids.has(id)); if (stations.length > 15) stations = []; // all of them: about the whole line
    list.push({ id: `caltrain-${Id}`, key: 'caltrain', kind, ...(head && body ? { title: head.replace(/^Accessibility: /, '').replace(/\.$/, ''), text: body } : headline(text, 'Caltrain notice')), stations: stations.length ? stations : stationsIn(text, sys), from: span?.Start || null, until: span?.End || null });
  }
  return list;
}

const SOON = /schedule|holiday|closed|closure|no service|construction/i;
const weight = a => a.kind === 'delay' ? 0 : a.kind === 'notice' && SOON.test(a.title + a.text) ? 1 : a.kind === 'elevator' ? 2 : 3;

/** systems: the page's railroads (array or Map), for station names. */
export function serviceAlerts({ systems = [], now, get = fetch, changed = () => {}, hidden = () => document.hidden }) {
  const sysOf = key => [...systems.values()].find(s => s.key === key), bart = cmd => `${BART}bsa.aspx?cmd=${cmd}&key=${BART_KEY}&json=y`;
  const job = (every, url, read) => ({ every, url, read, due: 0, fails: 0, got: [], heard: 0 });
  const jobs = [
    job(120, bart('bsa'), json => bartAlerts(json, sysOf('bart'))),
    job(600, bart('elev'), json => bartAlerts(json, sysOf('bart'))),
    job(300, CALTRAIN + 'api/v1/servicealerts/Caltrain', json => caltrainAlerts(json, sysOf('caltrain'), now())),
  ];
  let timer = null, shown = '[]';
  const list = () => {
    const t = now(), seen = new Set();
    return jobs.flatMap(j => t - j.heard < 3600 ? j.got : []).filter(a => !(a.until && a.until < t) && !seen.has(a.key + a.title + a.text) && seen.add(a.key + a.title + a.text)).sort((a, b) => weight(a) - weight(b) || (b.from || 0) - (a.from || 0));
  };
  const tell = () => { const s = JSON.stringify(list()); if (s !== shown) { shown = s; changed(); } };
  async function run(j) {
    const t = now(); j.due = Infinity;
    try {
      const r = await get(j.url, { credentials: 'omit', referrerPolicy: 'no-referrer', ...AbortSignal.timeout && { signal: AbortSignal.timeout(15000) } }); if (!r.ok) throw Error('HTTP ' + r.status);
      j.got = j.read(await r.json()); j.heard = t; j.fails = 0; j.due = t + j.every;
    } catch { j.due = t + Math.min(1800, j.every * 2 ** ++j.fails); }
    if (timer !== null) tell();
  }
  const tick = () => { const t = now(); if (!hidden()) for (const j of jobs) if (t >= j.due) run(j); };
  return { start() { if (timer === null) { timer = setInterval(tick, 5000); tick(); } }, stop() { clearInterval(timer); timer = null; }, list };
}
