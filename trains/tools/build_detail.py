"""Build the vector tiles that turn the painted relief into a crisp city as you zoom in: scenery/detail/.

  python -I tools/build_detail.py CACHE [--have DIR] [--out scenery]

Needs numpy, pyarrow, shapely. Everything is downloaded once from the public Overture Maps files (OpenStreetMap and others) into the
folder CACHE, about 240 MB and two minutes; delete the folder to start from newer data, and always after the railroads in data/ change
their tracks, because the houses are fetched for the land along them. --have DIR uses o_streets.pkl, o_land.pkl and o_infra.pkl from DIR
instead of downloading them again (that older street file does not say which roads are ramps or tunnels, so both are
then drawn and the overview pack grows past 650 KB: for trials, not for the files the page uses).
A run after the downloads takes about two minutes, three processes and 3 GB of memory.

Layers (Mapbox vector tiles, extent 4096, zooms 10 to 13; zoom 13 serves all closer views):
  water     polygons
  park      polygons, kind: park, golf, reserve, cemetery (never overlapping each other or the water)
  air       polygons, kind: runway, taxiway, apron
  pier      polygons
  road      lines, c: 1 motorway, 2 trunk, 3 primary, 4 secondary, 5 tertiary, 6 smaller streets; small ones first, ramps from zoom 12;
            none on the water under the bridges of map/landmarks.js
  rail      lines: tracks in the open that no railroad in data/ runs on
  building  polygons, h: height in metres, b: where a part starts above the ground, w: 1 for one building in five, for lit windows;
            courtyards only where they are as large as a ball field

Buildings of one height share a feature. Each building is stored whole in the tile that holds its middle, so it can reach a little past
the tile's edge: that way no building is cut in two and set on two different heights of ground. Draw them as fill-extrusion, not as fill.

Within NEAR of a station or track in data/ (a dock, for the ferries), 3 km, there is every street and every building over 9 m; within STRIP, 450 m, of a
track that BART, Caltrain, SMART, Muni, VTA or the Capitol Corridor runs on in the open there is every building, houses included.
Elsewhere only motorways, trunk and primary roads, water and large parks. Where no height is known it is estimated: 3.2 m a floor plus 1 m,
or else 5 m for a house, 3 m for a garage or shed, 7 m for a building that covers more than 500 square metres.
"""
import argparse, collections, gzip, hashlib, json, math, multiprocessing, os, pickle, re, struct, sys, time
import numpy as np, shapely
import pyarrow.dataset as ds, pyarrow.fs as fs
import shapely.ops
from shapely import STRtree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pack

RELEASE = 'overturemaps-us-west-2/release/2026-12-16.0'
MAIN = (-123.05, 36.7, -121.2, 38.68)                                          # the map
EAST = [(-121.2, 36.7, -120.93, 38.0), (-121.5, 38.68, -121.0, 38.96)]         # what the Amtrak lines need beyond it
WET = (-123.4, 36.4, -120.7, 39.2)                                             # water is taken wider, so that tiles at the rim are whole
ZOOMS = (10, 11, 12, 13)
TOP, EXTENT, BUFFER = 13, 4096, 48
SIZE = EXTENT << TOP                    # the world's width in units of the deepest zoom, the unit used all through
METRE = SIZE / (2 * math.pi * 6378137 * math.cos(math.radians(37.8)))  # units in a metre, 1.06
NEAR, STRIP = 3000, 450
SPLIT, FULL = 12, 420e3                 # zoom of the smallest packs; packs are joined with their neighbors up to about this size
KINDS = {'motorway': 1, 'trunk': 2, 'primary': 3, 'secondary': 4, 'tertiary': 5, 'residential': 6, 'unclassified': 6, 'living_street': 6}
IDLE = {'is_abandoned', 'is_disused', 'is_under_construction'}
RIDDEN = ('bart', 'caltrain', 'smart', 'muni', 'vta')
# For each zoom: the smallest lake and park (square metres), how far a line may be straightened (metres), the least building height
LAKE = {10: 100e3, 11: 30e3, 12: 4e3, 13: 400}
PARK = {10: 1000e3, 11: 200e3, 12: 15e3, 13: 500}
EASE = {10: 26, 11: 13, 12: 2.5, 13: .8}
TALL = {10: 60, 11: 28, 12: 20, 13: 0}
ROADS = {10: 3, 11: 3, 12: 5, 13: 6}

F = ds.field


# ---------------------------------------------------------------- downloads

def overture(theme, columns, boxes, which):
    s3 = fs.S3FileSystem(anonymous=True, region='us-west-2', proxy_options=os.environ.get('HTTPS_PROXY'))
    inside = None
    for w, s, e, n in boxes:
        q = (F('bbox', 'xmin') < e) & (F('bbox', 'xmax') > w) & (F('bbox', 'ymin') < n) & (F('bbox', 'ymax') > s)
        inside = q if inside is None else inside | q
    d = ds.dataset(f'{RELEASE}/theme={theme}', filesystem=s3)
    yield from d.scanner(columns=columns, filter=inside if which is None else inside & which, batch_size=50000).to_batches()


def cached(name, make):
    path = os.path.join(args.cache, name + '.pkl')
    if not os.path.exists(path):
        t = time.time()
        rows = make()
        with open(path + '.part', 'wb') as f:
            pickle.dump(rows, f, protocol=5)
        os.replace(path + '.part', path)
        say(f'downloaded {name}: {len(rows)} in {time.time() - t:.0f} s')
    return pickle.load(open(path, 'rb'))


def rows(theme, columns, boxes, which=None):
    return lambda: [r for b in overture(theme, columns, boxes, which) for r in b.to_pylist()]


def had(file, *what):
    """A theme for the whole area, or an older download of the main box from --have and only the rest from the network."""
    name, theme, columns, which = what
    old = args.have and os.path.join(args.have, file)
    if old and os.path.exists(old):
        return pickle.load(open(old, 'rb')) + cached(name + '_east', rows(theme, columns, EAST, which))
    return cached(name, rows(theme, columns, [MAIN, *EAST], which))


def houses(strip, near):
    """Buildings: all of them in the strip, those over 9 m or 3 floors within NEAR."""
    def make():
        out, seen = [], set()
        shapely.prepare([strip, near])
        for b in overture('buildings/type=building', ['id', 'geometry', 'height', 'min_height', 'num_floors', 'class', 'has_parts', 'is_underground', 'bbox'], [MAIN, *EAST], None):
            if not b.num_rows:
                continue
            side = {k.name: np.array(b['bbox'].field(k.name)) for k in b.schema.field('bbox').type}
            x, y = units((side['xmin'] + side['xmax']) / 2, (side['ymin'] + side['ymax']) / 2)
            tall = (b['height'].fill_null(0).to_numpy() > 9) | (b['num_floors'].fill_null(0).to_numpy() >= 3)
            keep = shapely.contains_xy(strip, x, y)
            keep[tall] |= shapely.contains_xy(near, x[tall], y[tall])
            for r in b.filter(keep).drop_columns(['bbox']).to_pylist():
                if r['id'] not in seen and not r['is_underground']:
                    seen.add(r['id'])
                    out.append(r)
        return out
    return make


# ---------------------------------------------------------------- shapes

def units(lon, lat):
    lat = np.radians(lat)
    return (np.asarray(lon) / 360 + .5) * SIZE, (.5 - np.log(np.tan(np.pi / 4 + lat / 2)) / (2 * np.pi)) * SIZE


def flat(shapes):
    """Lon/lat shapes, or their WKB, on the map's plane."""
    g = np.asarray(shapes, dtype=object)
    if len(g) and isinstance(g[0], bytes):
        g = shapely.from_wkb(g)
    return shapely.transform(shapely.force_2d(g), lambda p: np.column_stack(units(p[:, 0], p[:, 1])))


def areal(shapes):
    """Only the polygons, each valid."""
    g = np.asarray(shapes, dtype=object)
    g = shapely.make_valid(g[np.isin(shapely.get_type_id(g), (3, 6, 7))], method='structure')
    g = shapely.get_parts(shapely.get_parts(g))
    return g[shapely.get_type_id(g) == 3]


def merged(polygons):
    return shapely.get_parts(shapely.union_all(polygons, grid_size=.01))


def big(polygons, m2):
    return polygons[shapely.area(polygons) > m2 * METRE ** 2]


def chopped(polygons):
    """The same area in pieces of modest detail: cutting a park out of the whole Pacific takes long."""
    out, todo = [], list(polygons)
    while todo:
        p = todo.pop()
        if shapely.get_num_coordinates(p) < 800:
            out.append(p)
            continue
        w, s, e, n = p.bounds
        half = [(w, s, (w + e) / 2, n), ((w + e) / 2, s, e, n)] if e - w > n - s else [(w, s, e, (s + n) / 2), (w, (s + n) / 2, e, n)]
        todo += areal([shapely.intersection(p, shapely.box(*b)) for b in half]).tolist()
    return np.array(out, dtype=object)


def ways(rows):
    """Streets or railroads in use, without their tunnels: [(line, class, is it a ramp)], and the tunnels."""
    g = flat([r['geometry'] for r in rows])
    out, under = [], []
    for line, r in zip(g, rows):
        ramp, flags = r.get('subclass') == 'link', r.get('road_flags') or r.get('rail_flags') or ()
        if any(IDLE & set(f['values']) for f in flags):
            continue
        dark = [f['between'] or (0, 1) for f in flags if 'is_tunnel' in f['values']]
        if not dark:
            out.append((line, r['class'], ramp))
            continue
        at = 0
        for a, b in sorted(dark) + [(1, 1)]:
            if a - at > 1e-6:
                out.append((shapely.ops.substring(line, at, a, True), r['class'], ramp))
            if b > a:
                under.append(shapely.ops.substring(line, a, b, True))
            at = max(at, b)
    return out, under


def joined(lines):
    lines = np.asarray(lines, dtype=object)
    return shapely.get_parts(shapely.line_merge(shapely.multilinestrings(shapely.get_parts(shapely.get_parts(lines))))) if len(lines) else lines


def railroads():
    """From data/: every track, those ridden in the open or not by the lines whose surroundings are modeled, and the ferry docks."""
    every, ridden, docks = [], [], []
    for file in sorted(os.listdir(os.path.join(HERE, '..', 'data'))):
        s = json.load(open(os.path.join(HERE, '..', 'data', file)))
        if s['key'] == 'ferry':
            docks += [p[1:3] for p in s['stations']]
            continue
        line = [shapely.LineString(p) for p in s['shapes']]
        every += line
        used = {p['shape'] for p in s['patterns'] if s['key'] in RIDDEN or s['routes'][p['route']][2] == 'Capitol Corridor'}
        ridden += [line[i] for i in used]
    return flat(every), flat(ridden), flat([shapely.Point(p) for p in docks])


def under_bridges(water):
    """The water beneath the bridges that map/landmarks.js builds: a street drawn there would lie flat on the sea under its own bridge."""
    text = open(os.path.join(HERE, '..', 'map', 'landmarks.js')).read()
    decks = [shapely.LineString(json.loads(p)) for p in re.findall(r'path\((\[\[.*?\]\])\)', text)]
    spans = shapely.buffer(flat(decks), 60 * METRE, cap_style='flat')
    return shapely.union_all(areal(shapely.intersection(shapely.union_all(spans), water[shapely.intersects(water, shapely.union_all(spans))])))


def guess(r, area):
    if r.get('height'):
        return r['height']
    if r.get('num_floors'):
        return r['num_floors'] * 3.2 + 1
    if r.get('class') in ('garage', 'garages', 'shed', 'carport', 'roof', 'shelter', 'static_caravan') or area < 35:
        return 3
    return 7 if area > 500 else 5


def blocks(rows, parts, water, piers):
    """[polygon], [height], [base]: buildings as they are drawn. A building that is mapped in parts is drawn as its parts."""
    g = shapely.make_valid(flat([r['geometry'] for r in rows]), method='structure')
    own = collections.defaultdict(list)
    for p, shape in zip(parts, shapely.make_valid(flat([p['geometry'] for p in parts]), method='structure')):
        if not p['is_underground'] and (p['height'] or p['num_floors']):
            own[p['building_id']].append((shape, p))
    out = []
    for r, shape, area in zip(rows, g, shapely.area(g) / METRE ** 2):
        top, base = guess(r, area), r['min_height'] or 0
        if r['class'] == 'bridge_structure' or top > 250 and area < 800:   # bridge towers, and Sutro Tower: open steelwork, not solid blocks
            continue
        mine = [(s, guess(p, 100), p['min_height'] or 0) for s, p in own.get(r['id'], ())] if r['has_parts'] else []
        out += mine
        if not mine:
            out.append((shape, top, base))
        elif sum(s.area for s, _, b in mine if b < 4) < shape.area * .8:   # the parts leave some of the ground plan bare
            out.append((shape, min([top] + [h for _, h, _ in mine]), 0))
    shape, h, b = (np.array(c, dtype=t) for c, t in zip(zip(*out), (object, float, float)))
    shape, i = shapely.get_parts(shape, return_index=True)
    h, b = h[i], b[i]
    small = lambda ring: shapely.Polygon(ring).area < 1200 * METRE ** 2                          # courtyards go, stadiums stay open
    shape = np.array([shapely.Polygon(p.exterior, [q for q in p.interiors if not small(q)]) for p in shape], dtype=object)
    shape = shapely.simplify(shape, .9 * METRE)
    middle = shapely.centroid(shape)
    wet = STRtree(water).query(middle, 'within')[0]
    dry = STRtree(piers).query(middle[wet], 'dwithin', 15 * METRE)[0]
    afloat = np.setdiff1d(wet, wet[dry])
    keep = (shapely.get_type_id(shape) == 3) & (shapely.area(shape) > 18 * METRE ** 2) & (np.maximum(np.rint(h), 3) > np.rint(b))
    keep[afloat] = False
    say(f'{len(afloat)} buildings in open water left out')
    return shape[keep], np.maximum(np.rint(h[keep]), 3).astype(int), np.rint(b[keep]).astype(int)


# ---------------------------------------------------------------- tiles

def varint(n):
    out = bytearray()
    while n > 127:
        out.append(n & 127 | 128)
        n >>= 7
    out.append(n)
    return bytes(out)


SHORT = [varint(n) for n in range(1 << 14)]


def numbers(ns):
    return b''.join([SHORT[n] if n < 16384 else varint(n) for n in ns])


def field(n, data):
    return varint(n << 3 | 2) + varint(len(data)) + data


class Layer:
    """One layer of one tile. add() takes whole-number paths; rings are given open, outer rings clockwise on the screen, holes the other way."""

    def __init__(self, name):
        self.name, self.features, self.keys, self.values = name, [], {}, {}

    def add(self, form, paths, **facts):
        cmd, px, py = [], 0, 0
        for path in paths:
            for i, (x, y) in enumerate(path):
                if i < 2:
                    cmd.append(9 if i == 0 else (len(path) - 1) << 3 | 2)
                dx, dy = x - px, y - py
                cmd += (dx << 1 ^ dx >> 31, dy << 1 ^ dy >> 31)
                px, py = x, y
            if form == 3:
                cmd.append(15)
        if cmd:
            tags = [n for k, v in facts.items() for n in (self.keys.setdefault(k, len(self.keys)), self.values.setdefault(v, len(self.values)))]
            self.features.append((field(2, numbers(tags)) if tags else b'') + bytes((24, form)) + field(4, numbers(cmd)))

    def bytes(self):
        worth = [field(1, v.encode()) if isinstance(v, str) else b'\x28' + varint(v) for v in self.values]
        return field(3, field(1, self.name.encode()) + b''.join(field(2, f) for f in self.features) + b''.join(field(3, k.encode()) for k in self.keys)
                     + b''.join(field(4, v) for v in worth) + b'\x28' + varint(EXTENT) + b'\x78\x02')


def rings(polygons):
    """Whole-number polygons as paths for Layer.add."""
    out = []
    for p in shapely.orient_polygons(polygons, exterior_cw=False):   # y runs down, so this is clockwise on the screen
        for ring in (p.exterior, *p.interiors):
            path = shapely.get_coordinates(ring)[:-1].astype(int).tolist()
            if len(path) > 2:
                out.append(path)
    return out


def whole(polygons, least=6):
    """Polygons rounded to the tile's grid, still valid, specks dropped."""
    g = shapely.get_parts(shapely.set_precision(polygons, 1))
    g = g[shapely.get_type_id(g) == 3]
    return g[shapely.area(g) > least]


def house(ring, x0, y0):
    """One ring of a building in tile units. MapLibre leaves out walls that run exactly along the grid outside the tile, so those are tilted by one unit."""
    path = [[x - x0, y - y0] for x, y in ring]
    for i, p in enumerate(path):
        q = path[i - 1]
        for c in (0, 1):
            if p[c] == q[c] and not 0 <= p[c] <= EXTENT:
                p[c] += 1 if p[c] > 0 else -1
    return path


def tiles(task):
    """All tiles under one tile of the lowest zoom."""
    X, Y = task
    out, sizes = {}, collections.Counter()
    for z in ZOOMS:
        n, scale, down = 1 << z - ZOOMS[0], 1 / (1 << TOP - z), EXTENT << TOP - z
        x0, y0, pad = X * n * down, Y * n * down, BUFFER / scale
        here = shapely.box(x0 - pad, y0 - pad, x0 + n * down + pad, y0 + n * down + pad)
        areas, lines = [], []
        for layer, facts, shapes, tree in LAYERS[z]:
            g = shapes[tree.query(here, 'intersects')]
            if len(g):
                g = shapely.get_parts(shapely.intersection(g, here))
                (areas if layer in ('water', 'park', 'air', 'pier') else lines).append((layer, facts, g, STRtree(g)))
        outline, at, facts = BUILDINGS[z]
        a, b = np.searchsorted(at, [X * n * 2 ** 32, (X * n + n) * 2 ** 32])
        mine = collections.defaultdict(list)
        for i in range(a, b):
            if Y * n <= at[i] % 2 ** 32 < Y * n + n:
                mine[int(at[i])].append(i)
        for tx in range(X * n, X * n + n):
            for ty in range(Y * n, Y * n + n):
                ox, oy = tx * down, ty * down
                box = (ox - pad, oy - pad, ox + down + pad, oy + down + pad)
                made = {}
                layer_of = lambda name: made.setdefault(name, Layer(name))
                local = lambda g: shapely.transform(g, lambda p: (p - (ox, oy)) * scale)
                for name, facts_, g, tree in areas:
                    g = g[tree.query(shapely.box(*box), 'intersects')]
                    if len(g):
                        layer_of(name).add(3, rings(whole(local(shapely.intersection(g, shapely.box(*box))))), **facts_)
                for name, facts_, g, tree in lines:
                    g = g[tree.query(shapely.box(*box), 'intersects')]
                    if not len(g):
                        continue
                    g = shapely.get_parts(shapely.clip_by_rect(g, *box))
                    paths = []
                    for line in local(g[shapely.get_type_id(g) == 1]):
                        p = np.rint(shapely.get_coordinates(line)).astype(int)
                        p = p[np.r_[True, (p[1:] != p[:-1]).any(1)]]
                        if len(p) > 1:
                            paths.append(p.tolist())
                    layer_of(name).add(2, paths, **facts_)
                group = collections.defaultdict(list)
                for i in mine.get(tx * 2 ** 32 + ty, ()):
                    group[facts[i]] += [house(ring, tx * EXTENT, ty * EXTENT) for ring in outline[i]]
                for (h, base, warm), paths in sorted(group.items()):
                    layer_of('building').add(3, paths, h=h, **({'b': base} if base else {}), **({'w': 1} if warm else {}))
                data = {k: v.bytes() for k, v in made.items() if v.features}
                if data:
                    for k, v in data.items():
                        sizes[z, k] += len(gzip.compress(v, 9))
                    out[z, tx, ty] = gzip.compress(b''.join(data.values()), 9, mtime=0)
    return out, sizes


def outlines(shape, h, b, z):
    """Buildings for one zoom: outlines on its grid, the tile each belongs to, and height, base and warmth."""
    scale = 1 / (1 << TOP - z)
    keep = h >= TALL[z]
    if z == ZOOMS[0]:
        keep &= shapely.area(shape) > 300
    warm = np.array([hash((round(x), round(y))) % 5 == 0 for x, y in shapely.get_coordinates(shapely.centroid(shape[keep]))])
    g = shapely.transform(shape[keep], lambda p: p * scale)
    if z < TOP:
        g = shapely.simplify(g, .7)
    g = shapely.set_precision(g, 1)
    g, i = shapely.get_parts(g, return_index=True)
    ok = (shapely.get_type_id(g) == 3) & (shapely.area(g) >= 2)
    g, i = shapely.orient_polygons(g[ok], exterior_cw=False), i[ok]
    x, y = (np.floor(shapely.get_coordinates(shapely.centroid(g)) / EXTENT)).astype(np.int64).T
    at = x * 2 ** 32 + y
    order = np.argsort(at, kind='stable')
    facts = list(zip(h[keep][i][order].tolist(), b[keep][i][order].tolist(), warm[i][order].tolist()))
    return [[shapely.get_coordinates(q)[:-1].astype(int).tolist() for q in (p.exterior, *p.interiors)] for p in g[order]], at[order], facts


def join(folder):
    """pack.write makes one pack for each tile of zoom SPLIT; most hold little. Put neighbors together in one file, so that the page asks for few."""
    path = os.path.join(folder, 'index.json')
    packs = json.load(open(path))['detail']['packs']
    held, joined_ = {}, {}
    for key, (file, size) in packs.items():
        if not key.startswith(f'{SPLIT}/'):  # streets from afar, a small file for each square of the first zoom
            joined_[key] = [file, size]
            continue
        data = open(os.path.join(folder, file), 'rb').read()
        n = struct.unpack('<I', data[4:8])[0]
        held[tuple(map(int, key.split('/')[1:]))] = json.loads(data[8:8 + n]), data[8 + n:]
        os.remove(os.path.join(folder, file))

    def store(keys, z, x, y):
        head, body = {}, []
        at = 0
        for k in keys:
            head.update({t: [at + o, n] for t, (o, n) in held[k][0].items()})
            body.append(held[k][1])
            at += len(held[k][1])
        h = json.dumps(head, separators=(',', ':')).encode()
        whole = b'BAY1' + struct.pack('<I', len(h)) + h + b''.join(body)
        file = f'detail/{z}-{x}-{y}-{hashlib.sha256(whole).hexdigest()[:8]}.pack'  # the content in the name, as in pack.py
        with open(os.path.join(folder, file), 'wb') as f:
            f.write(whole)
        joined_.update({f'{SPLIT}/{k[0]}/{k[1]}': [file, len(whole)] for k in keys})

    def visit(keys, z, x, y):
        if not keys:
            return
        if z == SPLIT or sum(len(held[k][1]) + 22 * len(held[k][0]) for k in keys) <= FULL:
            return store(keys, z, x, y)
        s = SPLIT - z - 1
        for i in range(4):
            cx, cy = 2 * x + i % 2, 2 * y + i // 2
            visit([k for k in keys if (k[0] >> s, k[1] >> s) == (cx, cy)], z + 1, cx, cy)

    top = SPLIT - 5
    for x, y in sorted({(k[0] >> 5, k[1] >> 5) for k in held}):
        visit(sorted(k for k in held if (k[0] >> 5, k[1] >> 5) == (x, y)), top, x, y)
    index = json.load(open(path))
    index['detail']['packs'] = joined_
    json.dump(index, open(path, 'w'), separators=(',', ':'), sort_keys=True)
    files = {f: n for f, n in joined_.values()}
    say(f'{len(files)} packs, {sum(files.values()) / 1e6:.2f} MB, largest {max(files.values()) / 1e3:.0f} KB, middle {sorted(files.values())[len(files) // 2] / 1e3:.0f} KB')


def say(*a):
    print(f'{time.time() - START:5.0f} s ', *a, flush=True)


def main():
    global LAYERS, BUILDINGS
    every, ridden, docks = railroads()
    near = shapely.union_all(shapely.buffer(np.r_[shapely.simplify(every, 20), docks], NEAR * METRE))

    rail = cached('rail', rows('transportation/type=segment', ['geometry', 'class', 'rail_flags'], [MAIN, *EAST], F('subtype') == 'rail'))
    open_, under = ways(rail)
    gone = shapely.union_all(shapely.buffer(under, 30 * METRE))
    above = shapely.union_all(shapely.buffer([l for l, c, _ in open_], 15 * METRE))
    tracks = shapely.union_all(ridden)
    seen = shapely.union_all([shapely.difference(tracks, gone), shapely.intersection(tracks, above)])
    strip = shapely.union_all(shapely.buffer(shapely.simplify(joined([seen]), 20), STRIP * METRE))
    say(f'tracks in the open {seen.length / METRE / 1000:.0f} km of drawn line, strip {strip.area / METRE ** 2 / 1e6:.0f} km2, near {near.area / METRE ** 2 / 1e6:.0f} km2')
    other = joined([l for l, c, _ in open_ if c != 'funicular'])
    other = joined(shapely.difference(other, shapely.union_all(shapely.buffer(every, 16 * METRE))))
    other = other[shapely.length(other) > 80 * METRE]

    wet = cached('water', rows('base/type=water', ['geometry', 'subtype', 'class'], [WET], ~F('subtype').isin(['physical', 'spring', 'stream']) & ~F('class').isin(['swimming_pool', 'reflecting_pool', 'wastewater'])))
    water = big(merged(areal(flat([r['geometry'] for r in wet]))), LAKE[13])
    say(f'{len(water)} waters')

    infra = had('o_infra.pkl', 'infra', 'base/type=infrastructure', ['geometry', 'subtype', 'class'], F('subtype').isin(['airport', 'pier']))
    kinds = np.array([r['class'] for r in infra])
    g = flat([r['geometry'] for r in infra])
    thin = shapely.get_type_id(g) == 1

    def built(names, width):
        k = np.isin(kinds, names)
        return areal(np.r_[g[k & ~thin], shapely.buffer(g[k & thin], width / 2 * METRE, cap_style='flat')])
    pier = merged(built(['pier'], 4))
    runway = merged(built(['runway', 'stopway'], 46))
    taxiway = merged(np.r_[built(['taxiway'], 22), built(['taxilane'], 14)])
    apron = merged(built(['apron', 'helipad'], 20))
    taxiway = shapely.difference(taxiway, shapely.union_all(runway))
    apron = shapely.difference(apron, shapely.union_all(np.r_[runway, taxiway]))

    land = had('o_land.pkl', 'land', 'base/type=land_use', ['geometry', 'subtype', 'class'], F('subtype').isin(['park', 'golf', 'recreation', 'protected', 'cemetery']))
    kind = {'golf_course': 'golf', 'cemetery': 'cemetery', 'grave_yard': 'cemetery', 'park': 'park', 'village_green': 'park', 'recreation_ground': 'park'}
    green = collections.defaultdict(list)
    for r, shape in zip(land, flat([r['geometry'] for r in land])):
        k = kind.get(r['class']) or ('reserve' if r['subtype'] == 'protected' else None)
        if k:
            green[k].append(shape)
    lakes = chopped(water)
    taken, parks = np.r_[lakes, runway], {}
    for k in ('golf', 'cemetery', 'park', 'reserve'):
        mine = merged(areal(green[k]))
        tree, cut = STRtree(taken), []
        for p in mine:
            over = taken[tree.query(p, 'intersects')]
            cut.append(shapely.difference(p, shapely.union_all(over)) if len(over) else p)
        parks[k] = big(areal(cut), PARK[13])
        taken = np.r_[taken, chopped(parks[k])]
    say('parks', {k: len(v) for k, v in parks.items()})

    street, _ = ways(had('o_streets.pkl', 'streets', 'transportation/type=segment', ['geometry', 'class', 'subclass', 'road_flags'], (F('subtype') == 'road') & F('class').isin(list(KINDS))))
    line = np.array([l for l, _, _ in street], dtype=object)
    spanned = under_bridges(water)
    shapely.prepare(spanned)
    over = shapely.intersects(spanned, line)
    line[over] = shapely.difference(line[over], spanned)
    c = np.array([KINDS[k] for _, k, _ in street])
    ramp = np.array([r for _, _, r in street])
    shapely.prepare(near)
    close = shapely.intersects(near, line)
    say(f'{len(line)} street pieces, {close.sum()} near a railroad')

    rows_ = cached('buildings', houses(strip, near))
    parts = cached('parts', rows('buildings/type=building_part', ['building_id', 'geometry', 'height', 'min_height', 'num_floors', 'is_underground'], [MAIN, *EAST]))
    shape, h, b = blocks(rows_, parts, lakes, pier)
    known = sum(bool(r['height'] or r['num_floors']) for r in rows_)
    say(f'{len(shape)} buildings and parts; height or floors known for {known} of {len(rows_)}')

    LAYERS, BUILDINGS = {}, {}
    for z in ZOOMS:
        ease, wide = EASE[z] * METRE, z >= 12
        soft = lambda g, m2: (lambda s: s[~shapely.is_empty(s)])(shapely.make_valid(shapely.simplify(big(g, m2), ease)))
        layers = [('water', {}, soft(water, LAKE[z]))]
        layers += [('park', {'kind': k}, soft(parks[k], PARK[z])) for k in ('reserve', 'park', 'golf', 'cemetery')]
        if z >= 11:
            layers += [('air', {'kind': 'runway'}, soft(runway, 0))]
        if wide:
            layers += [('air', {'kind': 'taxiway'}, soft(taxiway, 0)), ('air', {'kind': 'apron'}, soft(apron, 0)), ('pier', {}, soft(pier, 0))]
        for k in range(ROADS[z], 0, -1):
            layers.append(('road', {'c': k}, shapely.simplify(joined(line[(c == k) & (close | (k < 4)) & (wide | ~ramp)]), ease)))
        if wide:
            layers.append(('rail', {}, shapely.simplify(other, ease)))
        LAYERS[z] = [(n, f, g, STRtree(g)) for n, f, g in layers if len(g)]
        BUILDINGS[z] = outlines(shape, h, b, z)
    say('shapes ready')

    down = SIZE >> ZOOMS[0]
    area = shapely.union_all([*(shapely.box(*map(float, (*units(w, n), *units(e, s)))) for w, s, e, n in [MAIN]), near])
    w, s, e, n = (int(v // down) for v in area.bounds)
    tasks = [(x, y) for x in range(w, e + 1) for y in range(s, n + 1) if area.intersects(shapely.box(x * down, y * down, x * down + down, y * down + down))]
    made, sizes = {}, collections.Counter()
    with multiprocessing.get_context('fork').Pool(3) as pool:
        for t, s in pool.imap_unordered(tiles, tasks):
            made.update(t)
            sizes.update(s)
    lon = lambda x: x / (1 << ZOOMS[0]) * 360 - 180
    lat = lambda y: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / (1 << ZOOMS[0])))))
    xs, ys = zip(*tasks)
    bounds = [round(v, 5) for v in (lon(min(xs)), lat(max(ys) + 1), lon(max(xs) + 1), lat(min(ys)))]
    say(f'{len(made)} tiles')
    pack.write(args.out, 'detail', made, cuts=[ZOOMS[0], SPLIT], type='vector', tileSize=512, gzip=True, bounds=bounds, attribution='Overture Maps Foundation, OpenStreetMap contributors')
    join(args.out)
    names = ['water', 'park', 'air', 'pier', 'road', 'rail', 'building']
    print('KB'.rjust(6), *(n.rjust(9) for n in names))
    for z in ZOOMS:
        print(f'z{z}'.rjust(6), *(f'{sizes[z, n] / 1e3:9.0f}' for n in names))


START = time.time()
if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('cache')
    ap.add_argument('--have')
    ap.add_argument('--out', default=os.path.join(HERE, '..', 'scenery'))
    args = ap.parse_args()
    os.makedirs(args.cache, exist_ok=True)
    main()
