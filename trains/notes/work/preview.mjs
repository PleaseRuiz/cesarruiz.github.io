// Builds the private preview (a claude.ai artifact) of this page:  node trains/notes/work/preview.mjs OUT
// It copies what the page needs to OUT/page and writes OUT/calls.json: the files in calls of at most 250, the scenery first and the page itself last,
// so that the old preview works until the new one is whole. To publish, only with the owner's word:
//   1. list_files of the artifact (slug in NEXT_STEPS.md); every path there that is not in calls.json goes into `remove` of the last call.
//   2. publish_files once per call, each time with the version the call before gave back as base_version.
//   3. Open it: a page made of files has no picture in the gallery, and what follows from the rules there: no live reports (other hosts are blocked, so
//      everything goes by the timetable), no "Near me", no sharing, no offline copy.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const from = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), out = resolve(process.argv[2] || 'preview'), page = join(out, 'page');
const KEEP = [/^index\.html$/, /^(app|settings)\.js$/, /^style\.css$/, /^(data|lib|map|ui|scenery|vendor)\//, /^icons\/icon\.svg$/];
const all = readdirSync(from, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => relative(from, join(f.parentPath ?? f.path, f.name))).filter(f => KEEP.some(k => k.test(f))).sort();
rmSync(page, { recursive: true, force: true });
for (const f of all) { mkdirSync(dirname(join(page, f)), { recursive: true }); cpSync(join(from, f), join(page, f)); }

let html = readFileSync(join(page, 'index.html'), 'utf8'); const swap = (a, b) => { if (html.split(a).length !== 2) throw Error('index.html has changed: ' + a); html = html.replace(a, b); };
swap('<title>Bay Area trains</title>\n', `<title>Bay Area trains</title>
<meta name="claude:search" content="A 3D map of the San Francisco Bay Area with its trains, light rail, cable cars and ferries moving on it by the timetable. Tap a train to ride along behind it, a station for its departures, or drag through the day at the bottom. Also called a live train map, transit map or train tracker. Dark by night, like a relief map by day.">
`);
swap(',viewport-fit=cover', ''); // the app would draw the page under its own bar
swap('<link rel="manifest" href="manifest.webmanifest">\n', ''); swap('<link rel="apple-touch-icon" href="icons/apple-180.png">\n', '');
html = html.replace(/<meta (property="og:|name="twitter:)[^>]*>\n/g, ''); writeFileSync(join(page, 'index.html'), html);

const big = f => /\.pack$/.test(f), order = [...all.filter(big), ...all.filter(f => !big(f))], calls = []; let size = Infinity;
for (const f of order) { const n = statSync(join(page, f)).size; if (size + n > 50e6 || calls.at(-1).length >= 250) { calls.push([]); size = 0; } calls.at(-1).push({ as: f, path: join(page, f) }); size += n; }
if (!calls.at(-1).some(f => f.as === 'index.html')) throw Error('the page itself has to come last');
writeFileSync(join(out, 'calls.json'), JSON.stringify(calls, null, 1));
console.log(all.length, 'files in', calls.length, 'calls:', calls.map(c => `${c.length} files, ${(c.reduce((t, f) => t + statSync(f.path).size, 0) / 1e6).toFixed(1)} MB`).join('; '));
