// Map tiles out of bundles (see tools/pack.py). Teaches MapLibre addresses such as bay://relief/9/81/197.
const LIMIT = 90e6; // bytes of bundles kept in memory

/** Call once before making the map. base: address of the scenery folder, ending in '/'. Gives back the contents of its index.json. */
export async function packs(maplibregl, base, get = fetch) {
  const r = await get(base + 'index.json'); if (!r.ok) throw Error('scenery index: HTTP ' + r.status);
  const index = await r.json(), held = new Map(); let size = 0;
  async function load([file, bytes]) {
    let p = held.get(file);
    if (p) { held.delete(file); held.set(file, p); return p; } // most recently used last
    p = get(base + file).then(r => { if (!r.ok) throw Error(file + ': HTTP ' + r.status); return r.arrayBuffer(); }).then(b => {
      const n = new DataView(b).getUint32(4, true); return { b, start: 8 + n, head: JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, n))) };
    });
    held.set(file, p); size += bytes; p.catch(() => { if (held.get(file) === p) { held.delete(file); size -= bytes; } });
    for (const [old] of held) { if (size <= LIMIT || old === file) break; held.delete(old); size -= Object.values(index).flatMap(s => Object.values(s.packs)).find(x => x[0] === old)?.[1] || 0; }
    return p;
  }
  /** One tile's bytes, or null where the map has nothing there. */
  async function tile(set, z, x, y) {
    const s = index[set]; if (!s) return null;
    const pack = s.packs[z < s.split ? 'o' : `${s.split}/${x >> z - s.split}/${y >> z - s.split}`]; if (!pack) return null;
    const { b, start, head } = await load(pack), spot = head[`${z}/${x}/${y}`];
    return spot ? b.slice(start + spot[0], start + spot[0] + spot[1]) : null;
  }
  maplibregl.addProtocol('bay', async ({ url }) => {
    const [set, z, x, y] = url.slice(6).split('/'), s = index[set]; let data = await tile(set, +z, +x, +y);
    if (s?.type === 'vector') { if (data && s.gzip) data = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); return { data: data || new ArrayBuffer(0) }; }
    return { data: data || await blank(s) };
  });
  return Object.assign(index, { tile });
}

// Where a set of pictures has no tile: see-through, or flat ground at sea level for a height tile.
const blanks = {};
const blank = s => (blanks[s?.type] ||= (async () => {
  const c = new OffscreenCanvas(s?.tileSize || 256, s?.tileSize || 256), g = c.getContext('2d');
  if (s?.type === 'raster-dem') { g.fillStyle = 'rgb(128,0,0)'; g.fillRect(0, 0, c.width, c.height); }
  return (await c.convertToBlob({ type: 'image/png' })).arrayBuffer();
})()).then(b => b.slice(0));
