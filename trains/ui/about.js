// "About this map": what is live, what is timetable, whose data it is, and the choice between day and night.
import { html, fill } from './dom.js';
import { ago, dated } from './words.js';
import { serviceDay } from '../lib/time.js';
import { SYSTEMS } from '../lib/look.js';

const out = (url, text) => html`<a href="${url}" target="_blank" rel="noopener">${text}</a>`;
const SOURCE = { BART: "BART's open departures board, read every 30 seconds", 'BART trips': "BART's open trip feed, read every 30 seconds", Amtraker: 'positions from Amtraker, read every 3 minutes', 511: '511.org' };

/** For whoever is new here: what each of them is, and where it goes. */
const WHAT = {
  bart: 'The rapid transit of the whole region. Five lines, called by their colors, join San Francisco, both big airports, the East Bay and the north of San Jose.',
  caltrain: 'Trains down the Peninsula from San Francisco to San Jose, a few of them on to Gilroy.',
  smart: 'Trains through Sonoma and Marin counties, from Windsor to Larkspur, a short walk from the ferry.',
  amtrak: 'Capitol Corridor: San Jose and Oakland to Sacramento and Auburn. Gold Runner: Oakland and Sacramento to Bakersfield. Amtrak\'s long-distance trains: the California Zephyr to Chicago, the Coast Starlight between Seattle and Los Angeles.',
  muni: 'San Francisco\'s own: light rail lines called by letters, J, K, L, M, N and T, old streetcars on the F line, and three cable car lines.',
  vta: 'Light rail in San Jose and Silicon Valley: the Blue, Green and Orange lines.',
  ferry: 'Golden Gate Ferry sails to Marin County, San Francisco Bay Ferry to Oakland, Alameda, Richmond, Vallejo and South San Francisco.',
};

/** Until when a railroad's timetable is good. Some have two, from two companies. */
function ends(sys, t) {
  const { ymd } = serviceDay(t), one = (end, lead) => { const day = dated(end).replace(/^\w+, /, '') + ', ' + end.slice(0, 4); return ymd > end ? `${lead}ended on ${day}. Its last week is repeated.` : `${lead}good until ${day}.`; };
  return sys.until.length > 1 ? `. ${sys.until.map((end, n) => one(end, `${sys.look.parts[n]}: `)).join(' ')}` : one(sys.until[0], ', ');
}

/** systems: Map of those loaded; feeds: lib/live.js; t: the real time. */
export function about(root, { systems, feeds, t, look }) {
  const region = feeds.relay && ['caltrain', 'smart', 'muni', 'vta', 'ferry'].some(key => feeds.status(key).state === 'live');
  const rows = SYSTEMS.map(({ key, name }) => {
    const sys = systems.get(key), { state, source, at } = feeds.status(key);
    return html`<tr><th scope="row">${name}</th><td>${!sys ? 'Not loaded' : state === 'live' ? html`<b class="live">Live</b>, ${SOURCE[source]}. Last heard ${ago(Math.max(0, t - at))}.` : html`<b>Timetable</b>${ends(sys, t)}`}</td></tr>`;
  });
  fill(root.querySelector('.text'), html`
    <h2 id="about-name">About this map</h2>
    <p>The trains, light rail, cable cars and ferries of the San Francisco Bay Area: where they are now, and where the timetable puts them at any other time. Not on the map, among others: ACE and the airport AirTrain.</p>
    <fieldset class="looks"><legend>Colors</legend>${[['sun', 'By the sun'], ['day', 'Day'], ['night', 'Night']].map(([v, s]) => html`<label><input type="radio" name="look" value="${v}" ${v === look ? html`checked` : ''}><span>${s}</span></label>`)}</fieldset>
    <h3>Which is which</h3>
    <table>${SYSTEMS.map(({ key, name }) => html`<tr><th scope="row">${name}</th><td>${WHAT[key]}</td></tr>`)}</table>
    <h3>What is live</h3>
    <table>${rows}</table>
    <p>A solid roof is a train reported live. A hollow roof runs by the timetable.</p>
    <p>BART says when trains come and go, not where they are, so their places between stations are worked out from those times. Timetable trains are worked out the same way. Amtrak, Capitol Corridor and Gold Runner trains report their position by satellite every few minutes; what lies between two reports is worked out too. Nobody publishes where the Oakland Airport shuttle is.</p>
    <h3>Getting around</h3>
    <p>Drag to move, pinch or scroll to come closer, and drag with two fingers or the right mouse button to turn and tilt. On a keyboard, press / to search and Escape to close. While riding along, plus and minus change the distance.</p>
    <h3>Whose trains, whose data</h3>
    <p>Timetables are the ones BART, Caltrain, SMART, Amtrak, Capitol Corridor, Gold Runner, the SFMTA, VTA, Golden Gate Ferry and San Francisco Bay Ferry publish for apps. Live reports come from BART's own open data and from Amtraker (${out('https://amtraker.com', 'amtraker.com')}), a volunteer project whose data is open under the ${out('https://opendatacommons.org/licenses/by/1-0/', 'Open Data Commons Attribution License')}. ${region ? 'Caltrain, SMART, Muni, VTA and the ferries report through 511.org.' : feeds.relay ? 'Caltrain, SMART, Muni, VTA and the ferries can report through 511.org. Nothing comes in from there right now, so they follow their timetables.' : 'Everything else follows its timetable.'} The San Francisco Bay Ferry timetable is made available under the same license.</p>
    <h3>The map</h3>
    <p>© ${out('https://www.openstreetmap.org/copyright', 'OpenStreetMap contributors')} and Overture Maps Foundation. Heights: U.S. Geological Survey and NOAA, by way of Mapzen's terrain tiles. Drawn with MapLibre. Lettering: Barlow.</p>
    <h3>Your privacy</h3>
    <p>This page has no accounts, ads or trackers. Where you are is used on your own device and sent to nobody. This browser keeps the stations you opened last, the colors, the railroads you hid, and a copy of the page for when there is no connection. Live reports are fetched from ${feeds.relay ? "BART, Amtraker and this map's own relay" : 'BART and Amtraker'}, which see your internet address, as any website does.</p>
    <h3>Not official</h3>
    <p>This is a personal project. No transit agency made, approved or checked it, and their names are here only to say whose trains these are. The agencies give their data as is, without any warranty, and neither they nor their employees, officers, directors and agents are liable for any use of it or of this map. Before you run for a train, check with the railroad.</p>
    ${systems.get('muni')?.note && html`<h3>San Francisco's notice</h3><p>${systems.get('muni').note}</p>`}`);
}
