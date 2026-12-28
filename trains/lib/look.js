// Names, colours and vehicles: how each railroad looks and what a passenger would call it.
/** The systems on the map, in the order the panel lists them. core: loaded first; the rest follow once the map is up. parts: whose timetables, where there are two. */
export const SYSTEMS = [
  { key: 'bart', name: 'BART', color: '#0a7cb8', core: true },
  { key: 'caltrain', name: 'Caltrain', color: '#7a3b9a', core: true },
  { key: 'smart', name: 'SMART', color: '#3f7a2c', core: true },
  { key: 'amtrak', name: 'Capitol Corridor & Amtrak', color: '#23457f', core: true, parts: ['Capitol Corridor and Amtrak', 'Gold Runner'] },
  { key: 'muni', name: 'Muni Metro & cable cars', color: '#b5382f' },
  { key: 'vta', name: 'VTA light rail', color: '#4a6a78' },
  { key: 'ferry', name: 'Ferries', color: '#1d6f73', parts: ['Golden Gate Ferry', 'San Francisco Bay Ferry'] },
];

// BART's own line colours, a little deeper so they hold up on a map, and one colour each for the others.
const BART = { Red: '#ed1c24', Yellow: '#ffdd00', Orange: '#f7941d', Green: '#4db848', Blue: '#00a6e9', Grey: '#8d9ba1' };
const RAIL = { caltrain: '#7a3b9a', smart: '#3f7a2c', 'Capitol Corridor': '#23457f', 'California Zephyr': '#23457f', 'Coast Starlight': '#23457f', 'Gold Runner': '#b9862b' };
/** Left to right across a shared track, seen in one common direction. Lines not listed here are never drawn side by side. */
export const ORDER = { bart: ['Red', 'Yellow', 'Orange', 'Green', 'Blue', 'Grey'], muni: ['J', 'K', 'L', 'M', 'N', 'T', 'F', 'CA', 'PH', 'PM'], vta: ['Blue Line', 'Green Line', 'Orange Line', 'Holly Trolley'] };

/** The line a route belongs to: { id, name, color, kind }. BART's two directions are one line; so are Caltrain's service types. */
export function line(sys, route) {
  const [short, color, long, kind] = sys.routes[route], k = sys.key;
  if (k === 'bart') { const c = short.split('-')[0]; return { id: c, name: c === 'Grey' ? 'Airport shuttle' : c + ' line', color: BART[c] || color, kind }; }
  if (k === 'caltrain') return { id: short === 'South County' ? short : k, name: short.replace(/ Week(day|end)$/, ''), color: RAIL.caltrain, kind };
  if (k === 'smart') return { id: k, name: 'SMART', color: RAIL.smart, kind };
  if (k === 'amtrak') return { id: short, name: short, color: RAIL[short] || RAIL['Capitol Corridor'], kind };
  if (k === 'ferry') return { id: short, name: long.replace(/ Ferry$/, '') + ' ferry', color: '#1d6f73', kind };
  return { id: short, name: long && k === 'muni' ? long : short, color, kind };
}

/** 'BART to Antioch' */
export const title = run => `${run.sys.key === 'muni' ? line(run.sys, run.pat.route).name : run.sys.key === 'amtrak' ? line(run.sys, run.pat.route).name : run.sys.key === 'ferry' ? 'Ferry' : run.sys.key === 'vta' ? 'VTA' : run.sys.look.name} to ${run.pat.on || run.pat.to}`;
/** 'Yellow line', 'Train 167, Limited', 'Train 548', 'Harbor Bay ferry' */
export const subtitle = run => { const l = line(run.sys, run.pat.route), no = run.trip[1]; return run.sys.key === 'caltrain' ? `Train ${no || run.trip[0]}, ${l.name}` : run.sys.key === 'amtrak' && no ? `Train ${no}` : run.sys.key === 'smart' && no ? no : l.name; };

/**
 * The real vehicle: cars in a train and one car's size in metres. cars can be overridden by a live report (BART says how many).
 * style names the drawing: metro, emu (Caltrain's double-deck electric), dmu, loco (engine and coaches), tram, pcc (old streetcar), cable, ferry, pod.
 */
export function vehicle(run) {
  const l = line(run.sys, run.pat.route), k = run.sys.key, V = (style, cars, long, wide, tall) => ({ style, cars: run.report?.cars || cars, long, wide, tall });
  if (l.kind === 'shuttle') return V('pod', 3, 11, 2.7, 3.3);
  if (k === 'bart') return V('metro', 8, 21.3, 3.2, 3.2);
  if (k === 'caltrain') return l.id === 'South County' ? V('loco', 6, 25.9, 3, 4.8) : V('emu', 7, 25, 3, 4.9);
  if (k === 'smart') return V('dmu', 2, 25.9, 3.2, 4.4);
  if (k === 'amtrak') return V('loco', l.id === 'Capitol Corridor' || l.id === 'Gold Runner' ? 6 : 11, 25.9, 3.1, 4.9);
  if (l.kind === 'cable') return V('cable', 1, 8.4, 2.4, 3.2);
  if (l.kind === 'streetcar') return V('pcc', 1, 14.5, 2.7, 3.3);
  if (l.kind === 'ferry') return V('ferry', 1, 41, 11, 9);
  return k === 'vta' ? V('tram', 2, 27.4, 2.7, 3.7) : V('tram', 1, 22.9, 2.7, 3.5);
}
