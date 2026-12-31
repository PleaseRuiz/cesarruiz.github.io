// Map tiles out of bundles (see tools/pack.py). Teaches MapLibre addresses such as bay://relief/9/81/197.
import { bytes as fetched, json } from '../lib/get.js';

const LIMIT = 90e6; // bytes of bundles kept in memory
/** Unpacks a tile, or gives null where the browser cannot (iPhones before iOS 16.4): such a map goes without streets and buildings. */
export const unzip = data => typeof DecompressionStream === 'undefined' ? null : new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();

/** Call once before making the map. base: address of the scenery folder, ending in '/'. Gives back the contents of its index.json. */
export async function packs(maplibregl, base) {
  const index = await json(base + 'index.json', { idle: 10, waits: [1, 3] }), held = new Map(); let size = 0;
  async function load([file, bytes]) {
    let p = held.get(file);
    if (p) { held.delete(file); held.set(file, p); return p; } // most recently used last
    p = fetched(base + file).then(b => {
      const n = new DataView(b).getUint32(4, true); return { b, start: 8 + n, head: JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, n))) };
    });
    held.set(file, p); size += bytes; p.catch(() => { if (held.get(file) === p) { held.delete(file); size -= bytes; } });
    for (const [old] of held) { if (size <= LIMIT || old === file) break; held.delete(old); size -= Object.values(index).flatMap(s => Object.values(s.packs)).find(x => x[0] === old)?.[1] || 0; }
    return p;
  }
  /** One tile's bytes, or null where the map has nothing there. */
  async function tile(set, z, x, y) {
    const s = index[set]; if (!s) return null;
    const cut = s.cuts.findLast(c => c <= z), pack = s.packs[cut ? `${cut}/${x >> z - cut}/${y >> z - cut}` : 'o']; if (!pack) return null;
    const { b, start, head } = await load(pack), spot = head[`${z}/${x}/${y}`];
    return spot ? b.slice(start + spot[0], start + spot[0] + spot[1]) : null;
  }
  maplibregl.addProtocol('bay', async ({ url }) => {
    const [set, z, x, y] = url.slice(6).split('/'), s = index[set]; let data = await tile(set, +z, +x, +y);
    if (s?.type === 'vector') { if (data && s.gzip) data = await unzip(data); return { data: data || new ArrayBuffer(0) }; }
    if (!data) throw Object.assign(Error('no tile'), { status: 404 }); // MapLibre then goes on showing the coarser picture beneath, and says nothing
    return { data };
  });
  return Object.assign(index, { tile });
}
