// One ordinary visitor with the real live servers:  node live.cjs MINUTES   (first: python3 -m http.server 8135 in the folder above trains/)
// Requests are the page's own; they go out through curl. One line a minute goes into log.jsonl beside this file. "jumps" also counts what is no fault: the first
// minute, when trains slide from the timetable's place to the reported one; Amtrak's corrections; and the drawn train shrinking into its last station.
const { chromium } = require('playwright'), { execFile } = require('child_process'), fs = require('fs'); const MIN = +process.argv[2] || 90, LOG = __dirname + '/log.jsonl', wait = ms => new Promise(r => setTimeout(r, ms));
const HOSTS = ['api.bart.gov', 'api-v3.amtraker.com'], asked = {}, failed = {}, errors = [];
const curl = u => new Promise(r => execFile('curl', ['-sS', '--max-time', '14', '-w', '\n%{http_code}', u], { maxBuffer: 6e7, encoding: 'utf8' }, (e, out) => { if (e) return r(null); const i = out.lastIndexOf('\n'); r({ status: +out.slice(i + 1), body: out.slice(0, i) }); }));
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--js-flags=--expose-gc'] }), c = await b.newContext({ viewport: { width: 420, height: 700 }, deviceScaleFactor: 1 }), p = await c.newPage(); fs.writeFileSync(LOG, '');
  p.on('pageerror', e => errors.push('page ' + e.message.slice(0, 200))); p.on('console', m => { if (m.type() === 'error') errors.push('console ' + m.text().slice(0, 200)); });
  await p.route(u => !['localhost', '127.0.0.1'].includes(u.hostname), async r => { const u = new URL(r.request().url()), h = u.hostname; asked[h] = (asked[h] || 0) + 1; if (!HOSTS.includes(h)) return r.abort(); const x = await curl(u.href); if (!x) { failed[h] = (failed[h] || 0) + 1; return r.abort().catch(() => {}); } r.fulfill({ status: x.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: x.body }).catch(() => {}); });
  await p.goto('http://localhost:8135/trains/'); await p.waitForFunction(() => window.trains && trains().systems.size === 7 && trains().ride, null, { timeout: 90000 });
  await p.evaluate(() => { // watches every live train: where it was a second ago, and when it comes and goes
    window.seen = new Map(); window.tale = { jumps: [], gone: [], back: 0, checks: 0 }; const far = (a, b) => Math.hypot((a[0] - b[0]) * 88000, (a[1] - b[1]) * 111000);
    setInterval(() => { const { runs, layer: map, clock } = trains(), t = clock.now(), now = new Set(); tale.checks++;
      for (const run of runs) { const spot = map.spot(run); if (!spot) continue; const here = spot.p; now.add(run.key); const was = seen.get(run.key); if (was && Number.isFinite(here[0])) { const d = far(was.here, here), dt = Math.max(.2, t - was.t); if (d > 400 && d / dt > 90) tale.jumps.push([run.key, Math.round(d), Math.round(dt)]); } seen.set(run.key, { here, t, live: !!run.live }); }
      for (const [k, w] of seen) if (!now.has(k)) { seen.delete(k); tale.gone.push([k, w.live]); }
    }, 1000);
  });
  const t0 = Date.now(); for (let n = 0; Date.now() - t0 < MIN * 60000; n++) { await wait(60000); const s = await p.evaluate(async () => { globalThis.gc?.(); const { runs, systems, feeds } = trains(), by = {}; for (const r of runs) { const k = r.sys.key; (by[k] ||= [0, 0])[0]++; if (r.live) by[k][1]++; } const j = tale.jumps.splice(0), g = tale.gone.splice(0), c = tale.checks; tale.checks = 0; return { by, state: feeds ? [...systems.keys()].map(k => k + ':' + feeds.status(k).state).join(' ') : '', heap: Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6), jumps: j.length, worst: j.sort((a, b) => b[1] - a[1]).slice(0, 4), gone: g.length, notice: document.querySelector('.notice')?.innerText || '', checks: c }; }).catch(e => ({ broken: e.message.slice(0, 200) }));
    fs.appendFileSync(LOG, JSON.stringify({ min: Math.round((Date.now() - t0) / 60000), ...s, asked: { ...asked }, failed: { ...failed }, errors: errors.length, last: errors.slice(-2) }) + '\n'); if (n === 2) await p.screenshot({ path: 'at3.jpg', type: 'jpeg', quality: 80 }); }
  await p.screenshot({ path: 'end.jpg', type: 'jpeg', quality: 80 }); await b.close();
})().catch(e => { fs.appendFileSync(LOG, JSON.stringify({ stop: e.message.slice(0, 500) }) + '\n'); process.exit(1); });
