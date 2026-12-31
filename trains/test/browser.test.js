// The page itself, opened in a real Chrome: does everything come together? Skipped where no Chrome is found; CHROME=/path/to/it helps. Needs nothing installed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SYSTEMS } from '../lib/look.js';
import { back, dayOf } from '../lib/time.js';
import { system, runsOn, out } from '../lib/engine.js';
import { write } from '../ui/link.js';

const HOME = fileURLToPath(new URL('..', import.meta.url)), KIND = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const chrome = [process.env.CHROME, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(c => c && spawnSync(c, ['--version']).status === 0);
const how = { skip: chrome ? false : 'no Chrome on this machine', timeout: 150000 };
const systems = SYSTEMS.map(s => system(s, JSON.parse(readFileSync(join(HOME, `data/${s.key}.json`), 'utf8')))), outAt = (s, t) => out(runsOn(s, t), t); let day = systems.flatMap(s => s.until).reduce((a, b) => a < b ? a : b), NOON;
do { day = back(day, 1); NOON = dayOf(day).zero + 43200; } while (!systems.every(s => outAt(s, NOON).length)); // a day all timetables know, whenever this runs, and no holiday
const wait = ms => new Promise(r => setTimeout(r, ms));

let server, browser, folder, call, heard = [], lacking = []; // lacking: what the page asked for in vain
const gone = () => browser.exitCode !== null || browser.signalCode !== null;
before(async () => {
  if (!chrome) return;
  server = createServer((q, a) => { const p = new URL(q.url, 'http://x').pathname; try { const b = readFileSync(join(HOME, p === '/' ? 'index.html' : p)); a.writeHead(200, { 'content-type': KIND[extname(p)] || (p === '/' ? KIND['.html'] : 'application/octet-stream') }).end(b); } catch { lacking.push(p); a.writeHead(404).end(); } });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok)); folder = mkdtempSync(join(tmpdir(), 'trains-'));
  browser = spawn(chrome, ['--headless=new', '--no-sandbox', '--remote-debugging-pipe', `--user-data-dir=${folder}`, '--no-first-run', '--no-proxy-server', '--disable-background-networking', '--disable-component-update', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  let id = 0, rest = ''; const waiting = new Map(); browser.stdio[3].on('error', () => {}); browser.on('exit', () => { for (const [, no] of waiting.values()) no(Error('Chrome is gone')); waiting.clear(); });
  browser.stdio[4].setEncoding('utf8').on('data', d => { const parts = (rest + d).split('\0'); rest = parts.pop(); for (const m of parts.map(p => JSON.parse(p))) { if (!m.id) heard.push(m); else { const [ok, no] = waiting.get(m.id) || []; waiting.delete(m.id); m.error ? no?.(Error(m.error.message)) : ok?.(m.result); } } });
  call = (method, params = {}, sessionId) => new Promise((ok, no) => { if (gone()) return no(Error('Chrome is gone')); waiting.set(++id, [ok, no]); browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0'); });
});
after(async () => {
  if (!chrome) return;
  if (!gone()) { const end = new Promise(ok => browser.once('exit', ok)); call('Browser.close').catch(() => {}); await Promise.race([end, new Promise(ok => setTimeout(ok, 5000).unref())]); if (!gone()) { browser.kill('SIGKILL'); await end; } }
  server.close(); for (let i = 0; i < 20; i++) { try { rmSync(folder, { recursive: true, force: true }); break; } catch { await wait(250); } } // its helpers may still be writing there
});

/** Opens the page at noon of that day and waits for all railroads. run(expression) works inside it; see(expression) waits until that is true. */
async function open(address = '', [width, height, mobile] = [900, 640, false]) {
  const { targetId } = await call('Target.createTarget', { url: 'about:blank' }), { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true }), tell = (m, p) => call(m, p, sessionId);
  const run = async expression => { const { result, exceptionDetails: bad } = await tell('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (bad) throw Error(`${expression}: ${bad.exception?.description || bad.text}`); return result.value; };
  const faults = () => heard.filter(m => m.sessionId === sessionId && m.method === 'Runtime.exceptionThrown').map(m => m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  const see = async (expression, secs = 60) => { for (const end = Date.now() + secs * 1000; ;) { if (await run(expression)) return; assert.deepEqual(faults(), []); assert.ok(Date.now() < end, `never came: ${expression}\n${await run('document.body.innerText.slice(0, 600)')}`); await wait(100); } };
  await tell('Runtime.enable'); await tell('Page.enable'); await tell('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }); await tell('Emulation.setTouchEmulationEnabled', { enabled: mobile });
  await tell('Page.addScriptToEvaluateOnNewDocument', { source: `{ const from = ${NOON * 1000} - performance.now(); Date.now = () => from + performance.now(); }` });
  await tell('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/${address}` }); await see(`window.trains && trains().systems.size === ${SYSTEMS.length} && !!trains().ride`);
  assert.ok(Math.abs(await run('trains().clock.now()') - NOON) < 90, 'the clock was not set');
  return { run, see, tell, faults, close: () => call('Target.closeTarget', { targetId }) };
}
const button = name => `[...document.querySelectorAll('button')].find(b => b.offsetParent && b.innerText.trim().startsWith(${JSON.stringify(name)}))`;

test('the page opens with every railroad, its stations and its trains on the map', how, async () => {
  const p = await open(); await p.see('trains().scene.map.areTilesLoaded()'); assert.deepEqual(lacking, []);
  // The map itself counts a picture that is missing as loaded, so ask for what only pictures can bring: hills, and the water of the near view.
  await p.see('trains().scene.height([-122.4528, 37.7552]) > 60'); await p.run('void trains().scene.map.jumpTo({ center: [-122.39, 37.79], zoom: 13 })'); await p.see(`trains().scene.map.areTilesLoaded() && trains().scene.map.querySourceFeatures('detail', { sourceLayer: 'water' }).length > 0`);
  const marks = await p.run(`trains().scene.map.getSource('stations').getData().then(d => { const n = {}; for (const { properties: { k } } of d.features) n[k] = (n[k] || 0) + 1; return n; })`);
  for (const { key } of SYSTEMS) assert.ok(marks[key] > 5, `${key} has ${marks[key] || 0} stations on the map`);
  await p.see(`new Set(trains().runs.map(r => r.sys.key)).size === ${SYSTEMS.length}`);
  await p.run('trains().pick(trains().runs[0])'); await p.see(`!!${button('Share')}`); // not taken for a page inside another page
  assert.deepEqual(p.faults(), []); await p.close();
});

test('a link to a station opens it with the boards of all railroads there, on a phone; and a ride is one tap away', how, async () => {
  const p = await open('#station-powell-st', [390, 700, true]); await p.see(`/BART/.test(document.body.innerText) && /Muni/.test(document.querySelector('[role=dialog], #card, .card')?.innerText || '')`);
  await p.run(`document.querySelector('#card .shut').click()`); await p.run(`${button('Ride')}.click()`); await p.see('!!trains().ride.run');
  assert.deepEqual(p.faults(), []); await p.close();
});

test('a link to a train goes there, also to one whose railroad was hidden', how, async () => {
  const p = await open(address('muni'), [900, 640, false]); await p.see('trains().scene.map.getZoom() > 13 && !trains().scene.map.isMoving()'); assert.match(await p.run('document.body.innerText'), /Ride along/);
  await p.run(`[...document.querySelectorAll('#lines button')].find(b => /VTA/.test(b.innerText)).click()`); assert.equal(await p.run(`trains().runs.some(r => r.sys.key === 'vta')`), false);
  await p.run(`location.hash = ${JSON.stringify(address('vta'))}`); await p.see(`trains().runs.some(r => r.sys.key === 'vta') && trains().scene.map.getCenter().lat < 37.5 && trains().scene.map.getZoom() > 13`);
  await p.run(`location.hash = '#station-atlantis-bart'`); await p.see(`/leads to nothing/.test(document.body.innerText) && location.hash === ${JSON.stringify(address('vta'))}`); // and what was open stays
  assert.deepEqual(p.faults(), []); await p.close();
});
/** The address of a train of this railroad that is out for another quarter of an hour. */
const address = key => write({ kind: 'train', run: outAt(systems.find(s => s.key === key), NOON).find(r => r.A[r.A.length - 1] > NOON + 900) });

test('a ride taken while a trip is planned: dragging the map ends it, and the trip is still there', how, async () => {
  const p = await open('#trip-embarcadero-to-downtown-berkeley', [1200, 860, false]), route = `trains().scene.map.getSource('route').getData().then(d => d.features.length)`; await p.see(`!!${button('Share this trip')} && ${route}.then(n => n > 0)`);
  await p.run(`${button('Take a ride')}.click()`); await p.see('!!trains().ride.run'); await wait(1500);
  for (const [type, x] of [['mousePressed', 500], ['mouseMoved', 520], ['mouseMoved', 640], ['mouseReleased', 640]]) await p.tell('Input.dispatchMouseEvent', { type, x, y: 250, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
  await p.see(`!trains().ride.run && !!${button('Ride')}`); await p.run(`${button('Back')}.click()`); await p.see(`!!${button('Share this trip')} && ${route}.then(n => n > 0)`);
  assert.deepEqual(p.faults(), []); await p.close();
});
