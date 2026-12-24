{
const $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';');
const LOOK = {
  bart: { name: 'BART', color: '#0a7cb8', long: 215 },
  caltrain: { name: 'Caltrain', color: '#7a3b9a', long: 180 },
  smart: { name: 'SMART', color: '#3f7a2c', long: 52 },
};
// BART's lines share track, so each is drawn a little to one side; the number is how many widths to the right, southbound.
const SIDE = { Red: -1.5, Yellow: -.5, Green: .5, Blue: 1.5, Orange: .5, Grey: 0 };
const TINT = { Yellow: '#ffdd00', Orange: '#f7941d', Red: '#ed1c24', Green: '#4db848', Blue: '#00a6e9', Grey: '#8d9ba1' };
const MAJOR = /^(Richmond|12th Street.*|Walnut Creek|Antioch|Dublin.*|Fremont|Berryessa.*|San Francisco International.*|San Francisco|San Jose Diridon|Palo Alto|Gilroy|Larkspur|Petaluma Downtown|Santa Rosa Downtown|Windsor|San Mateo)$/;
const SHORT = { 'San Francisco International Airport': 'SFO', 'Oakland International Airport': 'OAK Airport', '12th Street / Oakland City Center': '12th St Oakland', 'Berryessa / North San Jose': 'Berryessa', 'Dublin / Pleasanton': 'Dublin', 'Pleasant Hill / Contra Costa Centre': 'Pleasant Hill', 'Warm Springs / South Fremont': 'Warm Springs' };
const BOX = [[-123.22265625, 38.685509760012], [-121.2890625, 38.685509760012], [-121.2890625, 36.879620605026766], [-123.22265625, 36.879620605026766]];
const brief = n => SHORT[n] || n, now = () => Date.now() / 1000;
const clock = t => new Date(t * 1000).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' });

// --- time -------------------------------------------------------------------------------------------------
const LA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
const parts = t => Object.fromEntries(LA.formatToParts(t * 1000).map(p => [p.type, p.value]));
function serviceDay(t) { // date string, weekday (Monday 0) and the moment timetable hours count from
  const p = parts(t), u = Date.UTC(p.year, p.month - 1, p.day, 20) / 1000;
  return { ymd: p.year + p.month + p.day, dow: (new Date(u * 1000).getUTCDay() + 6) % 7, zero: u - (parts(u).hour - 12) * 3600 - 43200 };
}
const back = (ymd, n) => new Date(Date.UTC(+ymd.slice(0, 4), ymd.slice(4, 6) - 1, ymd.slice(6) - n)).toISOString().slice(0, 10).replace(/-/g, '');

// --- track geometry ---------------------------------------------------------------------------------------
const RAD = Math.PI / 180;
function hav(a, b) { const p = a[1] * RAD, q = b[1] * RAD, x = Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin((b[0] - a[0]) * RAD / 2) ** 2; return 12742017.6 * Math.asin(Math.sqrt(x)); }
function measure(line) { const c = [0]; for (let i = 1; i < line.length; i++) c.push(c[i - 1] + hav(line[i - 1], line[i])); return { line, cum: c, len: c.at(-1) }; }
function at(s, d) { // point and direction (metres east, north) at distance d
  d = Math.max(0, Math.min(s.len, d)); let lo = 0, hi = s.cum.length - 1;
  while (hi - lo > 1) { const m = lo + hi >> 1; s.cum[m] <= d ? lo = m : hi = m; }
  const a = s.line[lo], b = s.line[hi], t = (d - s.cum[lo]) / (s.cum[hi] - s.cum[lo] || 1), k = Math.cos(a[1] * RAD), e = (b[0] - a[0]) * k, n = b[1] - a[1], h = Math.hypot(e, n) || 1;
  return { p: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])], e: e / h, n: n / h, i: lo };
}
const shift = (p, east, north) => [p[0] + east / (111195 * Math.cos(p[1] * RAD)), p[1] + north / 111195];
function nearest(s, q) { // [metres off the track, distance along it]
  let best = [1e9, 0]; const k = Math.cos(q[1] * RAD) * 111195;
  for (let i = 1; i < s.line.length; i++) {
    const a = s.line[i - 1], b = s.line[i], bx = (b[0] - a[0]) * k, by = (b[1] - a[1]) * 111195, px = (q[0] - a[0]) * k, py = (q[1] - a[1]) * 111195;
    const t = Math.max(0, Math.min(1, (px * bx + py * by) / (bx * bx + by * by || 1))), m = Math.hypot(px - t * bx, py - t * by);
    if (m < best[0]) best = [m, s.cum[i - 1] + t * (s.cum[i] - s.cum[i - 1])];
  }
  return best;
}

// --- trains -----------------------------------------------------------------------------------------------
let roads = [], runs = [], picked = null, riding = false, lastList = 0;
const shown = new Map();
function runsOn(g, t) { // every trip whose service day could still matter at time t
  const out = [], today = serviceDay(t);
  for (const n of [1, 0]) {
    const day = n ? serviceDay(today.zero + 43200 - 86400) : today; let ymd = day.ymd; g.stale = false;
    while (ymd > g.last) { ymd = back(ymd, 7); g.stale = true; } // timetable ran out: use its last matching weekday
    for (const trip of g.trips) {
      const s = g.services[trip[5]];
      if (!s || s.cut.includes(ymd) || !(s.add.includes(ymd) || (s.days[day.dow] === '1' && s.start <= ymd && ymd <= s.end))) continue;
      out.push({ g, trip, key: g.key + trip[0] + day.ymd, ymd: day.ymd, pat: g.patterns[trip[2]], base: day.zero + trip[4], prof: g.profiles[trip[3]] });
    }
  }
  return out;
}
function plan(r) { // arrival and departure at each stop, with the live report worked in
  const n = r.pat.d.length, rep = r.g.live?.trips.get(r.trip[0]) || r.g.live?.trips.get(r.trip[1]);
  r.A = Array.from({ length: n }, (_, i) => r.base + r.prof[2 * i]); r.D = Array.from({ length: n }, (_, i) => r.base + r.prof[2 * i + 1]);
  r.live = false; r.late = 0; r.cancelled = false;
  if (!rep || (rep.date && rep.date !== r.ymd)) return r;
  if (rep.cancelled) { r.cancelled = true; return r; }
  const late = Array(n);
  if (rep.at && rep.time) {
    const [off, d] = nearest(r.g.shapes[r.pat.shape], rep.at); let i = 1;
    while (i < n - 1 && r.pat.d[i] < d) i++;
    const f = Math.max(0, Math.min(1, (d - r.pat.d[i - 1]) / (r.pat.d[i] - r.pat.d[i - 1])));
    const l = rep.time - (r.D[i - 1] + f * (r.A[i] - r.D[i - 1]));
    if (off < 1000 && Math.abs(l) < 7200) late.fill(d < 150 ? Math.max(0, l) : l);
  }
  for (const s of rep.stops) {
    const i = r.pat.ids.indexOf(s.id); if (i < 0) continue;
    const l = s.arr ? s.arr - r.A[i] : s.dep ? s.dep - r.D[i] : s.late;
    if (l !== undefined && Math.abs(l) < 7200) late[i] = l;
  }
  let k = late.findIndex(x => x !== undefined); if (k < 0) return r;
  let l = late[k]; r.late = l; r.live = true;
  for (let i = 0; i < n; i++) { l = late[i] ?? l; r.A[i] += l; r.D[i] += l; if (i) r.A[i] = Math.max(r.A[i], r.D[i - 1] + 10); r.D[i] = Math.max(r.D[i], r.A[i]); }
  return r;
}
function where(r, t) { // metres along the track, easing out of and into stations
  const d = r.pat.d, n = d.length; let i = 0;
  while (i < n && t >= r.D[i]) i++;
  if (!i) return d[0]; if (i === n || t >= r.A[i]) return d[Math.min(i, n - 1)];
  const T = r.A[i] - r.D[i - 1], x = (t - r.D[i - 1]) / T, e = Math.min(.25, 25 / T), v = 1 / (1 - e);
  const f = x < e ? v * x * x / (2 * e) : x > 1 - e ? 1 - v * (1 - x) ** 2 / (2 * e) : v * (x - e / 2);
  return d[i - 1] + f * (d[i] - d[i - 1]);
}
function relist() {
  const t = now(); lastList = t; runs = [];
  for (const g of roads) { g.all = runsOn(g, t).map(plan); runs.push(...g.all.filter(r => !r.cancelled && r.D[0] - 60 < t && t < r.A.at(-1) + 40)); }
  if (picked?.key) { const r = runs.find(r => r.key === picked.key); if (r) picked = r; else pick(null); }
  status(); if (picked) card();
}
const lineOf = r => r.g.routes[r.pat.route][0], tint = r => r.g.key === 'bart' ? TINT[lineOf(r).split('-')[0]] : LOOK[r.g.key].color;
const goal = r => r.g.stations[r.pat.stops.at(-1)][0];

// --- map --------------------------------------------------------------------------------------------------
const map = new maplibregl.Map({
  container: 'map', attributionControl: false, minZoom: 7.2, maxZoom: 15.5, maxPitch: 65, renderWorldCopies: false,
  center: [-122.2, 37.75], zoom: 8.5, pitch: 48, bearing: -24, maxBounds: [[-123.6, 36.6], [-120.9, 38.95]],
  style: { version: 8, light: { anchor: 'map', position: [1.5, 315, 35], intensity: .35 }, sources: { relief: { type: 'image', url: new URL('relief.jpg', document.baseURI).href, coordinates: BOX } },
    layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#4597b5' } }, { id: 'relief', type: 'raster', source: 'relief', paint: { 'raster-fade-duration': 0 } }] },
});
map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'Terrain: AWS Terrain Tiles (USGS and others). Water: Overture Maps, © OpenStreetMap contributors. Timetables: BART, Caltrain, SMART. Not affiliated with any railroad.' }), 'bottom-right');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches, narrow = () => innerWidth <= 700;
function home() {
  picked = null; riding = false; card();
  map.fitBounds([[-122.75, 37.2], [-121.75, 38.45]], { pitch: narrow() ? 35 : 48, bearing: -24, padding: narrow() ? { top: 150, bottom: 20, left: 0, right: 0 } : { top: 20, bottom: 20, left: 240, right: 20 }, duration: still ? 0 : 900 });
}
const GAP = [[7, 1.8], [10, 3.2], [13, 6], [16, 10]]; // pixels between BART's parallel lines, by zoom
const gapAt = z => { for (let i = 1; i < GAP.length; i++) if (z <= GAP[i][0]) { const [a, b] = [GAP[i - 1], GAP[i]]; return a[1] + (Math.max(z, a[0]) - a[0]) / (b[0] - a[0]) * (b[1] - a[1]); } return 10; };
const byZoom = k => ['interpolate', ['linear'], ['zoom'], ...GAP.flatMap(([z, g]) => [z, ['*', g, k]])];
const fc = f => ({ type: 'FeatureCollection', features: f });

function drawTracks() {
  const tracks = [], stations = [];
  for (const g of roads) {
    const seen = {};
    for (const p of g.patterns) { // the longest version of each line, southbound for BART
      const r = g.routes[p.route][0], k = g.key === 'bart' ? r.split('-')[0] : r === 'South County' ? r : g.key;
      if (g.key === 'bart' && !r.endsWith('-S')) continue;
      if (!seen[k] || g.shapes[p.shape].len > g.shapes[seen[k].shape].len) seen[k] = p;
    }
    for (const [k, p] of Object.entries(seen)) tracks.push({ type: 'Feature', properties: { road: g.key, side: SIDE[k] || 0, color: g.key === 'bart' ? TINT[k] : LOOK[g.key].color }, geometry: { type: 'LineString', coordinates: g.shapes[p.shape].line } });
    g.stations.forEach((s, i) => {
      stations.push({ type: 'Feature', properties: { road: g.key, i }, geometry: { type: 'Point', coordinates: s.slice(1, 3) } });
      const el = document.createElement('div'); el.className = 'st' + (MAJOR.test(s[0]) ? '' : ' minor'); el.textContent = brief(s[0]);
      (g.labels ||= []).push(new maplibregl.Marker({ element: el, anchor: 'left' }).setLngLat(s.slice(1, 3)).addTo(map));
    });
  }
  map.addSource('tracks', { type: 'geojson', data: fc(tracks) }); map.addSource('stations', { type: 'geojson', data: fc(stations) }); map.addSource('trains', { type: 'geojson', data: fc([]) });
  const off = byZoom(['get', 'side']), round = { 'line-cap': 'round', 'line-join': 'round' };
  map.addLayer({ id: 'casing', type: 'line', source: 'tracks', layout: round, paint: { 'line-color': '#14282f', 'line-offset': off, 'line-width': byZoom(1.6) } });
  map.addLayer({ id: 'tracks', type: 'line', source: 'tracks', layout: round, paint: { 'line-color': ['get', 'color'], 'line-offset': off, 'line-width': byZoom(.95) } });
  map.addLayer({ id: 'stations', type: 'circle', source: 'stations', paint: { 'circle-color': '#fff', 'circle-stroke-color': '#14282f', 'circle-stroke-width': 1.5, 'circle-pitch-alignment': 'map', 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 2, 11, 5, 14, 10] } });
  map.addLayer({ id: 'trains', type: 'fill-extrusion', source: 'trains', paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-vertical-gradient': true } });
}
function place(r, t, mpp) { // the train's middle, moved to its own line's side of the shared track
  const goal = where(r, t), was = shown.get(r.key); let d = goal; // after a new report, slide forward or wait; never jump back a little
  if (was !== undefined && Math.abs(goal - was) < 3000) d = goal > was ? was + Math.max((goal - was) * .15, Math.min(goal - was, 1)) : was;
  shown.set(r.key, d);
  const s = r.g.shapes[r.pat.shape], c = at(s, d), [k, way] = lineOf(r).split('-');
  const right = r.g.key === 'bart' ? (SIDE[k] || 0) * (way === 'S' ? 1 : -1) * gapAt(map.getZoom()) * mpp : 0;
  return { s, right, d, p: shift(c.p, c.n * right, -c.e * right), e: c.e, n: c.n };
}
function drawTrains(t) {
  const mpp = 78271.517 * Math.cos(37.8 * RAD) / 2 ** map.getZoom(), out = [];
  for (const r of runs) {
    if (!r.g.on) continue;
    const q = r.now = place(r, t, mpp), me = picked === r, long = Math.max(LOOK[r.g.key].long, (me ? 30 : 20) * mpp), wide = Math.max(3.2, (me ? 5.5 : 3.8) * mpp), h = Math.max(4.5, (me ? 11 : 6) * mpp);
    const a = Math.max(0, Math.min(q.s.len - long, q.d - long / 2)), nose = a + long * .8;
    const box = (d0, d1, color) => {
      const L = [], R = [], end = at(q.s, d1).i, ds = [d0]; for (let i = at(q.s, d0).i + 1; i <= end; i++) if (q.s.cum[i] > d0 && q.s.cum[i] < d1) ds.push(q.s.cum[i]); ds.push(d1);
      for (const d of ds) { const c = at(q.s, d); L.push(shift(c.p, c.n * (q.right - wide), -c.e * (q.right - wide))); R.unshift(shift(c.p, c.n * (q.right + wide), -c.e * (q.right + wide))); }
      const ring = [...R.reverse(), ...L.reverse()]; ring.push(ring[0]);
      out.push({ type: 'Feature', properties: { color, h }, geometry: { type: 'Polygon', coordinates: [ring] } });
    };
    box(a, nose, tint(r)); box(nose, a + long, '#14282f');
  }
  map.getSource('trains').setData(fc(out));
}

// --- panels -----------------------------------------------------------------------------------------------
function status() {
  const on = runs.filter(r => r.g.on), t = now();
  let s = `${on.length} trains out at ${clock(t)}`;
  if (!on.length) { const n = roads.filter(g => g.on).flatMap(g => g.all).filter(r => !r.cancelled && r.D[0] > t).sort((a, b) => a.D[0] - b.D[0])[0]; s = n ? `No trains out. Next: ${LOOK[n.g.key].name} to ${brief(goal(n))}, ${clock(n.D[0])}` : roads.some(g => g.on) ? `No trains out at ${clock(t)}` : 'Every railroad is switched off'; }
  $('#sum').textContent = s;
  for (const g of roads) {
    const mine = runs.filter(r => r.g === g), live = mine.filter(r => r.live).length;
    $(`#n-${g.key}`).textContent = mine.length;
    $(`#s-${g.key}`).textContent = live ? (live === mine.length ? 'live' : `${live} of ${mine.length} live`) : g.stale ? 'old timetable' : 'timetable';
  }
}
function pick(x) { picked = x; riding = false; card(); }
const mins = s => s < 45 ? 'now' : Math.round(s / 60) + ' min', lateText = r => !r.live ? 'Timetable only, no live report' : Math.abs(r.late) < 60 ? 'Live, on time' : `Live, ${Math.round(Math.abs(r.late) / 60)} min ${r.late > 0 ? 'late' : 'early'}`;
function card() {
  const el = $('#card'), t = now(); el.hidden = !picked; document.body.classList.toggle('carded', !!picked); if (!picked) return;
  const top = el.scrollTop, focus = document.activeElement?.id;
  if (picked.station) {
    const { g, i } = picked, list = g.all.flatMap(r => { const k = r.pat.stops.indexOf(i); return !r.cancelled && k >= 0 && k < r.pat.stops.length - 1 && r.D[k] > t && r.D[k] < t + 86400 ? [[r.D[k], r]] : []; }).sort((a, b) => a[0] - b[0]).slice(0, 8);
    el.innerHTML = `<header><h2>${esc(picked.station)}</h2><button class="x" id="shut" aria-label="Close">×</button></header><p>${LOOK[g.key].name} departures</p><ol>${list.map(([d, r]) => `<li style="--c:${tint(r)}"><i></i><span>${esc(brief(goal(r)))}</span><time>${d - t < 3600 ? mins(d - t) : clock(d)}</time></li>`).join('') || '<li><i></i><span>No more trains today</span></li>'}</ol>`;
  } else {
    const r = picked, no = r.g.key === 'bart' ? lineOf(r).split('-')[0] + ' line' : r.g.key === 'caltrain' ? `Train ${r.trip[1] || r.trip[0]}, ${lineOf(r)}` : r.trip[1];
    el.innerHTML = `<header><h2>${LOOK[r.g.key].name} to ${esc(brief(goal(r)))}</h2><button class="x" id="shut" aria-label="Close">×</button></header><p>${esc(no)}<br>${lateText(r)}</p><button id="ride">${riding ? 'Stop riding' : 'Ride along'}</button><ol>${r.pat.stops.map((s, k) => r.D[k] < t && k < r.pat.stops.length - 1 ? '' : `<li style="--c:${tint(r)}"><i></i><span>${esc(brief(r.g.stations[s][0]))}</span><time>${clock(r.A[k])}</time></li>`).join('')}</ol>`;
    $('#ride').onclick = () => { riding = !riding; if (riding) map.stop(); card(); };
  }
  $('#shut').onclick = () => pick(null); el.scrollTop = top; if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
}
map.on('click', e => {
  const near = (ps, max) => ps.map(([x, ll]) => { const q = map.project(ll); return [Math.hypot(q.x - e.point.x, q.y - e.point.y), x]; }).filter(v => v[0] < max).sort((a, b) => a[0] - b[0])[0]?.[1];
  const s = near(roads.filter(g => g.on).flatMap(g => g.stations.map((s, i) => [{ g, i, station: s[0] }, s.slice(1, 3)])), 14);
  const r = near(runs.filter(r => r.g.on && r.now).map(r => [r, r.now.p]), 22);
  pick(r || s || null);
});
map.on('dragstart', () => { if (riding) { riding = false; card(); } });
map.on('zoom', () => document.body.classList.toggle('near', map.getZoom() > 11.8));
$('#home').onclick = home;
addEventListener('keydown', e => { if (e.key === 'Escape') pick(null); });

// --- live reports -----------------------------------------------------------------------------------------
async function poll(g) {
  const url = FEEDS[g.key]; if (!url) return;
  try { const f = await (g.key === 'bart' ? Live.bart(url, g, () => runsOn(g, now())) : Live.get(url)); g.live = !f.time || now() - f.time < 600 ? f : null; g.got = now(); }
  catch { if (now() - (g.got || 0) > 300) g.live = null; } // a few missed reports are fine; after five minutes say so
  relist();
}

// --- start ------------------------------------------------------------------------------------------------
Promise.all([fetch('timetable.json').then(r => { if (!r.ok) throw Error(r.status); return r.json(); }), new Promise(r => map.on('load', r))]).then(([data]) => {
  roads = data; let off = []; try { off = JSON.parse(localStorage.trainsOff || '[]'); } catch {}
  for (const g of roads) {
    g.on = !off.includes(g.key); g.shapes = g.shapes.map(measure);
    g.last = Object.values(g.services).flatMap(s => [s.end, ...s.add]).sort().at(-1);
    $('#top').insertAdjacentHTML('beforeend', `<label class="sw" style="--c:${LOOK[g.key].color}"><input type="checkbox" id="t-${g.key}" ${g.on ? 'checked' : ''}><span><b>${LOOK[g.key].name}</b><small id="s-${g.key}"></small></span><output id="n-${g.key}"></output></label>`);
  }
  drawTracks(); $('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
  const show = () => {
    const on = ['in', ['get', 'road'], ['literal', roads.filter(g => g.on).map(g => g.key)]];
    for (const l of ['casing', 'tracks', 'stations']) map.setFilter(l, on);
    for (const g of roads) for (const m of g.labels) m.getElement().style.visibility = g.on ? '' : 'hidden';
    if (picked && !picked.g.on) pick(null); status();
  };
  for (const g of roads) $(`#t-${g.key}`).onchange = e => { g.on = e.target.checked; try { localStorage.trainsOff = JSON.stringify(roads.filter(g => !g.on).map(g => g.key)); } catch {} show(); };
  relist(); show(); home();
  for (const g of roads) { poll(g); setInterval(() => document.hidden || poll(g), g.key === 'bart' ? 30000 : 60000); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { relist(); roads.forEach(poll); } });
  let last = 0;
  requestAnimationFrame(function tick(ms) {
    requestAnimationFrame(tick);
    const t = now(); if (t - lastList > 15) relist();
    if (ms - last < (still ? 1000 : riding ? 33 : map.getZoom() > 11 ? 66 : 200)) return; last = ms;
    drawTrains(t);
    if (riding && picked?.now) {
      const q = picked.now, want = Math.atan2(q.e, q.n) / RAD, b = map.getBearing(), turn = ((want - b + 540) % 360) - 180, z = map.getZoom(), c = map.getCenter();
      map.jumpTo({ center: [c.lng + (q.p[0] - c.lng) * .15, c.lat + (q.p[1] - c.lat) * .15], zoom: z + (Math.max(z, 13.5) - z) * .06, pitch: 58, bearing: still ? b : b + turn * .04 });
    }
  });
  window.trains = () => ({ runs, roads, picked, map, pick, ride: () => { riding = true; } }); // for looking inside from the console
}).catch(e => { console.error(e); $('#sum').textContent = 'The map could not load. Reload the page to try again.'; });
}
