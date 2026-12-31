"""Paint the three pictures the map stands on and pack them into scenery/: relief (day), night, dem (heights).

  python -I tools/build_relief.py CACHE [--have DIR] [--only relief,night,dem] [--out scenery]

Needs numpy, scipy, pillow, pyarrow, shapely. Everything is downloaded once into the folder CACHE (about 800 MB, a few minutes):
heights from the public AWS terrain tiles, and water, land cover, streets and parks from the public Overture Maps files.
--have DIR reuses o_streets.pkl, o_land.pkl and water.pkl from DIR and downloads only what lies around them.
--only paints some of the sets. A full run takes about five minutes with the downloads, two without, and 6 GB of memory.

Every zoom level is painted for itself, from terrain smoothed for that level, so a small-scale picture is a calm small-scale painting and
not a shrunken large-scale one. Close detail covers CORE; the country around it is there at low zooms only, for the view to the horizon;
where a deeper tile is missing the map should go on showing the shallower one.
A tile is always painted whole, also where it reaches past the area asked for.
"""
import argparse, io, math, os, pickle, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np, shapely
import pyarrow.dataset as ds, pyarrow.fs as fs
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pack

RELEASE = 'overturemaps-us-west-2/release/2026-12-16.0'
CORE = (-123.45, 36.45, -120.85, 39.05)
NEAR = (-123.9, 36.45, -120.85, 39.05) # and at zoom 8 a column of sea more, for the whole-Bay view
WIDE = (-126.5, 34.8, -118, 41.2)
HILLS = (-124.7, 35.2, -119.5, 40.3)   # heights reach this far and sink to sea level toward the edge
FULL = (-123.8, 36.1, -120.4, 39.4)   # where water, land cover and streets are taken in full detail
FAR = (-135, 31.9, -112.5, 49)        # what the tiles at zoom 5 reach
SKY = (-134.9, 21.5, -90.1, 66.4)     # one or two very coarse tiles that carry on to the horizon
AREA = {3: SKY, 4: FAR, 5: WIDE, 6: WIDE, 7: HILLS, 8: NEAR, 9: CORE, 10: CORE}  # zoom of a 512 px picture tile: the area it covers
CUTS = [8, 9, 10]                      # each tile the opening view may need is a file of its own; heights of zoom 11 lie with those of zoom 10 (pack.py)
REGION = 9                             # zoom of the squares within which all pictures get the same quality
PAD = 128
f32 = np.float32

# ---------------------------------------------------------------- downloads

MAJOR = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary']
F = ds.field
KINDS = {  # name: (file, box, which rows)
    'water': ('base/type=water', FULL, ~F('subtype').isin(['physical', 'spring', 'stream']) & (F('class') != 'swimming_pool')),
    'water_far': ('base/type=water', SKY, F('subtype').isin(['ocean', 'lake', 'reservoir', 'river', 'water']) & (
        (F('bbox', 'xmax') - F('bbox', 'xmin') > .25) | (F('bbox', 'xmax') - F('bbox', 'xmin') > .012) & (F('bbox', 'xmax') < FAR[2]) & (F('bbox', 'ymin') > FAR[1]) & (F('bbox', 'ymax') < FAR[3]))),
    'cover': ('base/type=land_cover', FULL, F('cartography', 'min_zoom') >= 8),
    'cover_far': ('base/type=land_cover', SKY, F('cartography', 'max_zoom') <= 7),
    'streets': ('transportation/type=segment', FULL, (F('subtype') == 'road') & F('class').isin(MAJOR + ['residential', 'living_street', 'unclassified'])),
    'streets_far': ('transportation/type=segment', WIDE, (F('subtype') == 'road') & F('class').isin(MAJOR)),
    'towers': ('buildings/type=building', FULL, (F('height') > 9) | (F('num_floors') >= 3)),
    'land': ('base/type=land_use', FULL, F('subtype').isin(['park', 'golf', 'protected', 'cemetery']) & (F('bbox', 'xmax') - F('bbox', 'xmin') > .002)),
}
HAD = {'streets': ('o_streets.pkl', (-123.05, 36.7, -121.2, 38.68)), 'land': ('o_land.pkl', (-123.05, 36.7, -121.2, 38.68)), 'water': ('water.pkl', (-123.1, 36.88, -121.3, 38.7))}


def overture(kind, box):
    file, _, which = KINDS[kind]
    s3 = fs.S3FileSystem(anonymous=True, region='us-west-2', proxy_options=os.environ.get('HTTPS_PROXY'))
    inside = (F('bbox', 'xmin') < box[2]) & (F('bbox', 'xmax') > box[0]) & (F('bbox', 'ymin') < box[3]) & (F('bbox', 'ymax') > box[1])
    d = ds.dataset(f'{RELEASE}/theme={file}', filesystem=s3)
    if kind == 'towers':  # only where they stand and how much floor they have, in thousands of square metres
        rows = d.to_table(columns=['bbox', 'height', 'num_floors'], filter=inside & which).to_pylist()
        return [((b['xmin'] + b['xmax']) / 2, (b['ymin'] + b['ymax']) / 2,
                 (b['xmax'] - b['xmin']) * (b['ymax'] - b['ymin']) * 111.3 ** 2 * .79 * 1000 * .6 * (r['num_floors'] or r['height'] / 4)) for r in rows for b in [r['bbox']]]
    t = d.to_table(columns=['geometry', 'subtype'] + ([] if 'cover' in kind else ['class']), filter=inside & which)
    c = t.column('subtype').to_pylist()
    return list(zip(t.column('geometry').to_pylist(), c, c if 'cover' in kind else t.column('class').to_pylist()))


def features(kind):
    """[(geometry, subtype, class)] for one kind, from the cache or the network. Features met twice (at a seam between boxes) are kept once."""
    path = os.path.join(args.cache, kind + '.pkl')
    if not os.path.exists(path):
        box, rows, had = KINDS[kind][1], [], HAD.get(kind)
        if had and args.have and os.path.exists(os.path.join(args.have, had[0])):
            rows = [r if isinstance(r, tuple) else (r['geometry'], r['subtype'], r['class']) for r in pickle.load(open(os.path.join(args.have, had[0]), 'rb'))]
            w, s, e, n = had[1]
            boxes = [(box[0], box[1], box[2], s), (box[0], n, box[2], box[3]), (box[0], s, w, n), (e, s, box[2], n)]
        else:
            boxes = [box]
        for b in boxes:
            rows += overture(kind, b)
        rows = list({r[0]: r for r in rows}.values()) if boxes[1:] else rows
        pickle.dump(rows, open(path + '.part', 'wb'), protocol=5)
        os.replace(path + '.part', path)
        say(kind, len(rows), 'features')
    return pickle.load(open(path, 'rb'))


def heights(z, x0, y0, nx, ny):
    """Heights in metres for a block of 256 px terrain tiles."""
    folder = os.path.join(args.cache, 'dem')
    os.makedirs(folder, exist_ok=True)

    def one(a):
        z, x, y = a
        path = os.path.join(folder, f'{z}-{x}-{y}.png')
        if not os.path.exists(path):
            for wait in (1, 4, 0):
                try:
                    b = urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', timeout=60).read()
                    break
                except OSError:
                    if not wait: raise
                    time.sleep(wait)
            open(path + '.part', 'wb').write(b)
            os.replace(path + '.part', path)
        return np.asarray(Image.open(path).convert('RGB')).astype(f32)

    out = np.zeros((ny * 256, nx * 256), f32)
    todo = [(z, x, y) for x in range(x0, x0 + nx) for y in range(y0, y0 + ny)]
    with ThreadPoolExecutor(6) as p:
        for (_, x, y), r in zip(todo, p.map(one, todo)):
            out[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = r[..., 0] * 256 + r[..., 1] + r[..., 2] / 256 - 32768
    return out


# ---------------------------------------------------------------- drawing on a grid

def say(*a): print(f'{time.time() - T0:6.0f} s', *a, flush=True)


def world(c):
    """Longitude and latitude to web mercator, 0..1."""
    return np.stack([(c[:, 0] + 180) / 360, (1 - np.arcsinh(np.tan(np.radians(np.clip(c[:, 1], -85, 85)))) / math.pi) / 2], 1)


class Grid:
    """The pixels of all 512 px tiles at one zoom that touch an area, with a margin of PAD pixels for smoothing across the edge."""
    def __init__(s, z, area):
        (x0, y1), (x1, y0) = world(np.array([area[:2], area[2:]])) * 2 ** z
        s.z, s.x0, s.y0 = z, int(x0), int(y0)
        s.nx, s.ny = int(x1) - s.x0 + 1, int(y1) - s.y0 + 1
        s.w, s.h = s.nx * 512 + 2 * PAD, s.ny * 512 + 2 * PAD
        s.scale, s.origin = 512 * 2 ** z, np.array([s.x0 * 512 - PAD, s.y0 * 512 - PAD])
        lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (s.y0 + s.ny / 2) / 2 ** z))))
        s.m = 40075017 * math.cos(math.radians(lat)) / s.scale  # metres on the ground per pixel

    def px(s, c): return world(c) * s.scale - s.origin

    def lonlat(s):
        x, y = (s.origin[0] + np.arange(s.w) + .5) / s.scale, (s.origin[1] + np.arange(s.h) + .5) / s.scale
        return x * 360 - 180, np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * y))))

    def tiles(s, a, size=512, area=None):
        n, z = 512 // size, s.z + (size == 256)
        lo, hi = world(np.array([area[i] for i in (0, 3, 2, 1)]).reshape(2, 2)) * 2 ** z if area else (0, math.inf)
        for i in range(s.nx * n):
            for j in range(s.ny * n):
                at, y, x = np.array([s.x0 * n + i, s.y0 * n + j]), PAD + j * size, PAD + i * size
                if (at + 1 > lo).all() and (at < hi).all():
                    yield (z, int(at[0]), int(at[1])), a[y:y + size, x:x + size]

    def heights(s):
        """Terrain tiles one zoom deeper have the same pixels at half the tile size; the margin is half of one of them."""
        return heights(s.z + 1, s.x0 * 2 - 1, s.y0 * 2 - 1, s.nx * 2 + 2, s.ny * 2 + 2)[256 - PAD:PAD - 256, 256 - PAD:PAD - 256]

    def seabed(s):
        """The same, one zoom coarser and drawn twice the size. Out at sea the finest tiles hold no depths, only zeros; these do."""
        a = heights(s.z, s.x0 - 1, s.y0 - 1, s.nx + 2, s.ny + 2)[256 - PAD // 2:PAD // 2 - 256, 256 - PAD // 2:PAD // 2 - 256]
        return a.repeat(2, 0).repeat(2, 1)

    def polygons(s, shapes, colors, back, k=1, holes=True):
        """Fill polygons, largest first, so that a lake on an island, or a clearing in a wood, comes out on top. k: pixels drawn per pixel, for soft edges."""
        im = Image.new('L' if np.ndim(back) == 0 else 'RGB', (s.w * k, s.h * k), back)
        d = ImageDraw.Draw(im)
        b = s.px(shapely.bounds(shapes)[:, [0, 3, 2, 1]].reshape(-1, 2)).reshape(-1, 4)
        size = (b[:, 2] - b[:, 0]) * (b[:, 3] - b[:, 1])
        seen = (b[:, 2] > 0) & (b[:, 3] > 0) & (b[:, 0] < s.w) & (b[:, 1] < s.h) & (size > .3)
        for i in sorted(np.flatnonzero(seen), key=lambda i: -size[i]):
            rings = [shapes[i].exterior, *(shapes[i].interiors if holes else [])]
            for j, r in enumerate(rings):
                c = s.px(shapely.get_coordinates(r)) * k - .5
                if j == 0 or np.ptp(c[:, 0]) * np.ptp(c[:, 1]) > 1:
                    d.polygon(c.ravel().tolist(), fill=back if j else colors[i])
        return np.asarray(im.reduce(k) if k > 1 else im)

    def splat(s, p, v):
        """Add values at points to the grid, each shared between the four nearest pixels."""
        out = np.zeros(s.w * s.h, f32)
        p = p - .5
        q = np.floor(p).astype(int)
        r = p - q
        for dx in (0, 1):
            for dy in (0, 1):
                x, y = q[:, 0] + dx, q[:, 1] + dy
                ok = (x >= 0) & (y >= 0) & (x < s.w) & (y < s.h)
                share = v * np.abs(1 - dx - r[:, 0]) * np.abs(1 - dy - r[:, 1])
                out += np.bincount((y * s.w + x)[ok], share[ok], s.w * s.h).astype(f32)
        return out.reshape(s.h, s.w)

    def lamps(s, streets, towers):
        """How much light there is on the ground: weighted km of street per square km, and in the same measure the floor area of taller buildings, which is what makes a downtown bright."""
        a, b, w = streets
        a, b = a * s.scale - s.origin, b * s.scale - s.origin
        near = (np.maximum(a, b) > 0).all(1) & (np.minimum(a, b) < [s.w, s.h]).all(1)
        a, b, w = a[near], b[near], w[near]
        long = np.hypot(*(b - a).T)
        n = np.ceil(long * 1.5).astype(int).clip(1)
        i = np.repeat(np.arange(len(n)), n)
        t = (np.arange(len(i)) - np.repeat(np.cumsum(n) - n, n) + .5) / n[i]
        road = sum(s.splat(a[k] + (b - a)[k] * t[j:j + 3000000, None], (w * long / n)[k] * 1000 / s.m)
                   for j in range(0, len(i), 3000000) for k in [i[j:j + 3000000]])
        floor = s.splat(s.px(towers[:, :2]), towers[:, 2] * 1000 / s.m ** 2)
        return road, floor


def blur(a, px):
    return gaussian_filter(a, (px, px) + (0,) * (a.ndim - 2), mode='nearest', truncate=3) if px > .25 else a


def step(a, lo, hi):
    t = np.clip((a - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def rgb(h): return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], f32)
def ramp(v, stops):
    end = stops[-1][0]
    table = np.stack([np.interp(np.linspace(0, end, 4096), [s[0] for s in stops], [rgb(s[1])[i] for s in stops]) for i in range(3)], -1).astype(f32)
    return table[(v.clip(0, end) * (4095 / end) + .5).astype(np.uint16)]


def mix(a, b, t): return a + (b - a) * (t[..., None] if np.ndim(t) else t)


def parts(rows, keep=lambda s, c: True):
    """The polygons among some features, one by one, and the subtype of each."""
    rows = [r for r in rows if keep(r[1], r[2]) and r[0][1 if r[0][0] else 4] in (3, 6)]
    g, i = shapely.get_parts(shapely.from_wkb([r[0] for r in rows]), return_index=True)
    return g, [rows[j][1:] for j in i]


# ---------------------------------------------------------------- the ground

COVER = {'urban': 'dedbd6', 'crop': 'ecebda', 'grass': 'e0e2c3', 'shrub': 'c9d3a8', 'forest': 'a3bd8f', 'wetland': 'd6e0cd', 'barren': 'ebe4d3', 'snow': 'f4f4ef', 'moss': 'd9dfc4', 'mangrove': 'c4d2b0'}


class Ground:
    """What every picture of one zoom needs to know: heights, sea, water, land cover, light and shade."""
    def __init__(s, z):
        g = s.g = Grid(z, AREA[z])
        rows = kinds['water' if z >= 8 else 'water_far']
        k = 3 if g.w * g.h < 6e7 else 2
        s.water = g.polygons(rows[0], [255] * len(rows[0]), 0, k).astype(f32) / 255
        ocean = [i for i, c in enumerate(rows[1]) if c[0] == 'ocean']
        s.ocean = g.polygons(rows[0][ocean], [255] * len(ocean), 0, k).astype(f32) / 255
        if z >= 8:  # past the full-detail box only the coarse outlines are known
            far = kinds['water_far']
            lon, lat = g.lonlat()
            out = (lon[None] < FULL[0]) | (lon[None] > FULL[2]) | (lat[:, None] < FULL[1]) | (lat[:, None] > FULL[3])
            if out.any():
                s.water = np.where(out, g.polygons(far[0], [255] * len(far[0]), 0, k) / f32(255), s.water)
        raw = g.heights()
        s.sea = (s.ocean > .5) | ((s.water > .5) & (raw < 3))
        s.depth = np.where(s.water > .4, np.maximum(-(np.minimum(raw, g.seabed()) if z > 9 else raw), 0), 0)
        s.h = np.where(s.sea, 0, np.maximum(raw, 0)).astype(f32)

    def shade(s):
        """Light from the northwest, -1 (shadow) .. 1 (lit), 0 on the flat. Fine relief sits on top of broad relief, as a painter would lay it in;
        steepness is exaggerated more at small scales, where averaging has flattened the hills. Side lights keep ridges that run with the light from vanishing."""
        m, total = s.g.m, 0
        grow = (m / 60) ** .42
        for px, steep, weight in ((.7, 1.7, .42), (2.6, 2.7, .34), (8, 5, .26)):
            gy, gx = np.gradient(blur(s.h, px))
            gx, gy = gx / m * steep * grow, gy / m * steep * grow
            n = 1 / np.sqrt(gx * gx + gy * gy + 1)
            up = math.sin(math.radians(45))
            for way, part in ((315, .62), (275, .19), (355, .19)):
                a = math.radians(way)
                lit = ((gy * math.cos(a) - gx * math.sin(a)) * math.cos(math.radians(45)) + up) * n - up
                total = total + lit * weight * part
        return np.where(total > 0, np.tanh(total * 3.2), np.tanh(total * 2.3)).astype(f32)

    def cover(s):
        """Land cover as soft washes of color. The coarse map of the far country blends into the fine one."""
        g, out = s.g, []
        lon, lat = g.lonlat()
        for kind, soft in (('cover_far', 2.5), ('cover', max(1.2, 170 / g.m))):
            p, c = kinds[kind]
            a = g.polygons(p, [tuple(rgb(COVER.get(x[0], 'e0e2c3')).astype(int).tolist()) for x in c], tuple(rgb('dde0c4').astype(int).tolist()), holes=False).astype(f32)
            land = 1 - s.water + 1e-3
            out.append(blur(a * land[..., None], soft) / blur(land, soft)[..., None])
        edge = np.minimum(np.minimum(lon - FULL[0], FULL[2] - lon)[None], np.minimum(lat - FULL[1], FULL[3] - lat)[:, None])
        return mix(out[0], out[1], step(edge, 0, .3).astype(f32))

    def parks(s):
        g = s.g
        return g.polygons(kinds['land'][0], [255] * len(kinds['land'][0]), 0, holes=False) / f32(255) if g.z >= 8 else 0


def paint_day(s, light):
    h, m = blur(s.h, 1.5), s.g.m
    ground = ramp(h, [(0, 'f0ede3'), (25, 'ebeadb'), (120, 'd6dcb9'), (350, 'bccb98'), (750, 'a0b987'), (1500, 'b3c39b'), (2400, 'dddccb'), (3300, 'f3f2ec')])
    land = mix(ground, s.cover(), .55 * (1 - .6 * step(h, 1700, 2900)))
    dark, lit = np.maximum(-light, 0), np.maximum(light, 0)
    land = land * (1 - dark[..., None] * np.array([.60, .50, .46], f32))
    land = mix(land, rgb('fffbe9'), lit * .55)
    # Water: pale at the shore and over the shallows, then the even blue of the open sea, which is also the color behind the map.
    dry = 1 - np.clip(s.water + s.ocean, 0, 1)
    shore = np.clip(2 * blur(dry, max(.9, 170 / m)), 0, 1) * .5 + np.clip(1.6 * blur(dry, 1100 / m), 0, 1) * .5
    deep = blur(np.minimum(s.depth, 80), max(1.5, 450 / m))
    water = mix(ramp(deep, [(0, '7dbfd0'), (4, '68b0c7'), (12, '55a3be'), (30, '4597b5')]), rgb('a6d5dc'), shore * .8)
    out = np.clip(mix(land, water, s.water), 0, 255)
    return blur(out, .7) if s.g.z < 7 else out


def paint_night(s, light, road, floor):
    h, m = blur(s.h, 1.5), s.g.m
    land = ramp(h, [(0, '101c2c'), (150, '122132'), (600, '16283a'), (2000, '1c3044'), (3300, '2a3f54')])
    dark, lit = np.maximum(-light, 0), np.maximum(light, 0)
    land = mix(land * (1 - .62 * dark[..., None]), rgb('38526c'), lit * .42)
    out = mix(land, mix(np.broadcast_to(rgb('0b1826'), land.shape), rgb('081320'), step(blur(1 - s.water, 900 / m), .3, 0)), s.water)
    # Lone country roads stay dark: a street only shines where there are others around it.
    town = step(blur(road, max(.6, 700 / m)), 2.5, 11)
    lamps = (road * town + 14 * blur(floor, 150 / m)) * (1 - .8 * s.parks())
    core, near, halo = blur(lamps, max(.6, 70 / m)), blur(lamps, max(.9, 330 / m)), blur(lamps, max(1.2, 1400 / m))
    haze = blur(lamps, min(5000 / m, 60))
    glow = 1 - np.exp(-(core * .012 + near * .012 + halo * .009 + haze * .005))
    spark = 1 - np.exp(-np.maximum(core * .55 + near * .35 + halo * .3 - 14, 0) * .017)
    out = out * (1 - glow[..., None] * np.array([0, .1, .6], f32))
    out = out + (255 - out) * (glow[..., None] * np.array([.54, .275, .07], f32))
    out = out + (255 - out) * (spark[..., None] * np.array([.66, .52, .30], f32))
    return np.clip(out, 0, 255)


# ---------------------------------------------------------------- lamps

WEIGHT = {'motorway': 1.2, 'trunk': 1.2, 'primary': 1.7, 'secondary': 1.45, 'tertiary': 1.15, 'residential': .75, 'living_street': .75, 'unclassified': .6}


def segments(rows, scale=1):
    g = shapely.from_wkb([r[0] for r in rows])
    c, i = shapely.get_coordinates(g, return_index=True)
    c, same = world(c), i[1:] == i[:-1]
    w = np.array([WEIGHT[r[2]] for r in rows], f32) * scale
    w = w[i[:-1][same]]
    # Some stretches are brighter than others, so that a street looks like a string of lamps from above and not like a drawn line.
    return c[:-1][same], c[1:][same], w * np.random.default_rng(1).lognormal(-.6, 1.1, len(w)).clip(0, 6).astype(f32)


def all_streets():
    """Every street in the full-detail box, and beyond it main roads only, brightened to stand for the side streets that are missing."""
    def total(s): return float((np.hypot(*(s[1] - s[0]).T) * s[2]).sum())
    near = features('streets')
    every, main = segments(near), segments([r for r in near if r[2] in MAJOR])
    a, b, w = segments(features('streets_far'), total(every) / total(main))
    (x0, y1), (x1, y0) = world(np.array([FULL[:2], FULL[2:]]))
    out = ~((a > [x0, y0]) & (a < [x1, y1])).all(1)
    return tuple(np.concatenate(p) for p in zip(every, (a[out], b[out], w[out])))


# ---------------------------------------------------------------- tiles

def webp(a, q, **how):
    b = io.BytesIO()
    Image.fromarray(a).save(b, 'webp', quality=q, **{'method': 6, **how})
    return b.getvalue()


def dem_tiles(s):
    """Heights as 256 px tiles one zoom deeper. Whole metres close up; at small scales, where a step of some metres is far below a pixel, coarser, which halves the size."""
    z, g = s.g.z + 1, s.g
    unit = {11: 1, 10: 2, 9: 4, 8: 12, 7: 24, 6: 40}[z]
    lon, lat = g.lonlat()
    edge = np.minimum(np.minimum(lon - HILLS[0], HILLS[2] - lon)[None], np.minimum(lat - HILLS[1], HILLS[3] - lat)[:, None])
    h = blur(s.h, 2 if z > 7 else 1.5) * step(edge, 0, 1.2)
    h = np.where(s.sea, 0, np.round(h / unit) * unit).astype(int) + 32768
    tiles = dict(g.tiles(np.stack([h >> 8, h & 255, h * 0], -1).astype(np.uint8), 256, HILLS if z < 8 else NEAR if z == 8 else CORE))
    with ThreadPoolExecutor(4) as p:
        return dict(zip(tiles, p.map(lambda t: webp(t, 80, lossless=True, method=4), tiles.values())))


def fit(tiles, quality, limits):
    """Compress picture tiles region by region, giving up a little quality where one would be too big; the far country, seen through haze, gives up most."""
    regions, out = {}, {}
    for z, x, y in tiles:
        regions.setdefault((z >= REGION) and (x >> z - REGION, y >> z - REGION), []).append((z, x, y))
    for key, zxy in regions.items():
        q = quality
        while True:
            with ThreadPoolExecutor(4) as p:
                got = dict(zip(zxy, p.map(lambda k: webp(tiles[k], q - 15 * (k[0] < 7)), zxy)))
            if sum(map(len, got.values())) <= limits[bool(key)] or q <= 30: break
            q -= 4
        if q < quality: say('  region', key or 'overview', 'at quality', q)
        out.update(got)
    return out


if __name__ == '__main__':
    T0 = time.time()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('cache')
    ap.add_argument('--have')
    ap.add_argument('--only', default='relief,night,dem')
    ap.add_argument('--out', default=os.path.join(HERE, '..', 'scenery'))
    args = ap.parse_args()
    only = args.only.split(',')
    os.makedirs(args.cache, exist_ok=True)
    kinds = {k: parts(features(k)) for k in ('water', 'water_far', 'cover', 'cover_far')}
    if 'night' in only:
        kinds['land'] = parts(features('land'))
        streets, towers = all_streets(), np.array(features('towers'))
    say('read')
    day, night, dem = {}, {}, {}
    for z in AREA:
        s = Ground(z)
        light = s.shade()
        if 'relief' in only:
            day.update((k, t.astype(np.uint8)) for k, t in s.g.tiles(paint_day(s, light) + .5))
        if 'night' in only:
            night.update((k, t.astype(np.uint8)) for k, t in s.g.tiles(paint_night(s, light, *s.g.lamps(streets, towers)) + .5))
        if 'dem' in only and z > 4:
            dem.update(dem_tiles(s))
        say('zoom', z, s.g.nx, 'x', s.g.ny, 'tiles')
    facts = dict(cuts=CUTS, bounds=SKY)
    if day:
        say('relief', pack.write(args.out, 'relief', fit(day, 86, (340e3, 440e3)), type='raster', tileSize=512, **facts) // 1000, 'KB')
    if night:
        say('night', pack.write(args.out, 'night', fit(night, 84, (340e3, 440e3)), type='raster', tileSize=512, **facts) // 1000, 'KB')
    if dem:
        say('dem', pack.write(args.out, 'dem', dem, type='raster-dem', tileSize=256, encoding='terrarium', cuts=CUTS, bounds=HILLS) // 1000, 'KB')
