"""Turn the railroads' published timetables (GTFS zips) into trains/timetable.json.

    python3 -I trains/tools/build_timetable.py OUT.json bart=now.zip,next.zip caltrain=caltrain.zip smart=smart.zip

Standard library only. A railroad may give several files (this timetable and the next). Run it again whenever a railroad changes its timetable. Sources:
  BART      both zip links on https://www.bart.gov/schedules/developers/gtfs
            (google_transit.zip can hold only the next timetable, so check that a file covers today)
  Caltrain  https://data.trilliumtransit.com/gtfs/caltrain-ca-us/caltrain-ca-us.zip
  SMART     https://data.trilliumtransit.com/gtfs/smart-ca-us/smart-ca-us.zip
"""
import csv, io, json, math, sys, zipfile

R = 6371008.8


def rows(zips, name):
    out = []
    for n, z in enumerate(zips):
        if name not in z.namelist():
            continue
        for r in csv.DictReader(io.TextIOWrapper(z.open(name), 'utf-8-sig'), skipinitialspace=True):
            if r.get('shape_id'):
                r['shape_id'] += f'/{n}'  # the same name can mean a different track in the next file
            out.append(r)
    return out


def secs(t):
    h, m, s = t.strip().split(':')
    return int(h) * 3600 + int(m) * 60 + int(s)


def hav(a, b):
    """Same formula as the page uses, so distances along the track agree."""
    p, q = math.radians(a[1]), math.radians(b[1])
    x = math.sin((q - p) / 2) ** 2 + math.cos(p) * math.cos(q) * math.sin(math.radians(b[0] - a[0]) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(x))


def flat(p, o):
    return ((p[0] - o[0]) * 111195 * math.cos(math.radians(o[1])), (p[1] - o[1]) * 111195)


def seg(p, a, b):
    """Distance in metres from p to segment ab, and how far along it (0-1)."""
    bx, by = flat(b, a)
    px, py = flat(p, a)
    n = bx * bx + by * by
    t = max(0, min(1, (px * bx + py * by) / n)) if n else 0
    return math.hypot(px - t * bx, py - t * by), t


def simplify(pts, tol=6):
    keep, stack = {0, len(pts) - 1}, [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        d, k = max(((seg(pts[k], pts[i], pts[j])[0], k) for k in range(i + 1, j)), default=(0, 0))
        if d > tol:
            keep.add(k)
            stack += [(i, k), (k, j)]
    return [pts[k] for k in sorted(keep)]


def place(stops, line):
    """Best increasing set of positions for the stops along the line (dynamic programme over nearby segments)."""
    cum = [0]
    for a, b in zip(line, line[1:]):
        cum.append(cum[-1] + hav(a, b))
    layers = []
    for s in stops:
        c = [(d, cum[i] + t * (cum[i + 1] - cum[i])) for i in range(len(line) - 1) for d, t in [seg(s, line[i], line[i + 1])]]
        m = min(c)[0]
        layers.append(sorted((x, d) for d, x in c if d <= m + 150))
    best = [[(d, None) for _, d in layers[0]]]
    for k in range(1, len(layers)):
        cur, j, lo = [], 0, (1e18, None)
        for x, d in layers[k]:
            while j < len(layers[k - 1]) and layers[k - 1][j][0] < x:
                lo = min(lo, (best[-1][j][0], j), key=lambda v: v[0])
                j += 1
            cur.append((lo[0] + d, lo[1]))
        best.append(cur)
    j = min(range(len(best[-1])), key=lambda i: best[-1][i][0])
    if best[-1][j][0] > 1e17:
        raise ValueError('stops do not follow the track in order')
    out, worst = [], 0
    for k in range(len(layers) - 1, -1, -1):
        out.append(round(layers[k][j][0], 1))
        worst = max(worst, layers[k][j][1])
        j = best[k][j][1]
    return out[::-1], worst


def cut(line, a, b):
    """The piece of line between distances a and b."""
    out, c = [], 0
    b = min(b, sum(hav(p, q) for p, q in zip(line, line[1:])) - 0.01)  # distances are rounded: stay on the line
    for p, q in zip(line, line[1:]):
        n = hav(p, q)
        for x in (a, b):
            if c <= x <= c + n and n:
                t = (x - c) / n
                out.append((x, [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]))
        if a < c < b:
            out.append((c, p))
        c += n
    return [p for _, p in sorted(out, key=lambda v: v[0])]


def agency(key, paths):
    z = [zipfile.ZipFile(p) for p in paths.split(',')]
    routes = {r['route_id']: r for r in rows(z, 'routes.txt') if r['route_type'] in ('0', '1', '2')}
    stops = {s['stop_id']: s for s in rows(z, 'stops.txt')}
    trips = [t for t in rows(z, 'trips.txt') if t['route_id'] in routes]
    want, times = {t['trip_id'] for t in trips}, {}
    for r in rows(z, 'stop_times.txt'):
        if r['trip_id'] in want and r['arrival_time'].strip():
            times.setdefault(r['trip_id'], []).append((int(r['stop_sequence']), r['stop_id'], secs(r['arrival_time']), secs(r['departure_time'])))
    raw = {}
    for r in rows(z, 'shapes.txt'):
        raw.setdefault(r['shape_id'], []).append((int(r['shape_pt_sequence']), float(r['shape_pt_lon']), float(r['shape_pt_lat'])))
    out = dict(key=key, routes=[], stations=[], shapes=[], patterns=[], profiles=[], services={}, trips=[])
    ri, si, st, pi, fi, worst = {}, {}, {}, {}, {}, 0
    pieces, patched = {}, 0

    def station(sid):
        s = stops[sid]
        p = stops.get(s.get('parent_station') or '', s)
        if p['stop_id'] not in st:
            st[p['stop_id']] = len(out['stations'])
            name = p['stop_name'].replace(' Caltrain Station', '').replace(' Station', '').replace('SMART ', '').replace(' SMART', '')
            out['stations'].append([name, round(float(p['stop_lon']), 5), round(float(p['stop_lat']), 5), p['stop_id']])
        return st[p['stop_id']]

    def pos(i):
        return [float(stops[i]['stop_lon']), float(stops[i]['stop_lat'])]

    def patch(ids):
        """No usable track in the feed: join the pieces other trips use between the same stations (straight if none does)."""
        line = [pos(ids[0])]
        for a, b in zip(ids, ids[1:]):
            a, b = station(a), station(b)
            line += pieces.get((a, b)) or (pieces.get((b, a)) or [])[::-1] or [out['stations'][b][1:3]]
        return line

    trips = [t for t in trips if len(times.get(t['trip_id'], [])) > 1]
    # Two passes: trips whose own track fits their stops come first, so the rest can borrow from them.
    good = {}
    for t in trips:
        ids = tuple(x[1] for x in sorted(times[t['trip_id']]))
        k = (t['shape_id'], ids)
        if k not in good:
            good[k] = t['shape_id'] in raw and all(min(math.hypot(*flat(p[1:], pos(i))) for p in raw[t['shape_id']]) < 600 for i in ids)
        t['fits'] = good[k]
    trips.sort(key=lambda t: not t['fits'])

    for t in trips:
        tt = []
        for x in sorted(times[t['trip_id']]):
            if tt and station(tt[-1][1]) == station(x[1]):
                tt[-1] = tt[-1][:3] + (x[3],)  # listed twice while the train reverses: one stop
            else:
                tt.append(x)
        if len(tt) < 2:
            continue
        r = routes[t['route_id']]
        if r['route_id'] not in ri:
            ri[r['route_id']] = len(out['routes'])
            out['routes'].append([r['route_short_name'] or r['route_long_name'], '#' + r['route_color'].lower()])
        ids = tuple(x[1] for x in tt)
        sk = t['shape_id'] if t['fits'] else ids
        if sk not in si:
            si[sk] = len(out['shapes'])
            patched += not t['fits']
            pts = simplify([p[1:] for p in sorted(raw[sk])]) if t['fits'] else patch(ids)
            out['shapes'].append([[round(x, 5), round(y, 5)] for x, y in pts])
        pk = (t['route_id'], sk, ids, t['trip_headsign'])
        if pk not in pi:
            line = out['shapes'][si[sk]]
            d, w = place([pos(i) for i in ids], line)
            if t['fits']:
                for i in range(len(ids) - 1):
                    pieces.setdefault((station(ids[i]), station(ids[i + 1])), cut(line, d[i], d[i + 1]))
            worst = max(worst, w)
            pi[pk] = len(out['patterns'])
            out['patterns'].append(dict(route=ri[r['route_id']], shape=si[sk], to=t['trip_headsign'], stops=[station(i) for i in ids], ids=ids, d=d))
        base = tt[0][2]
        prof = tuple(v - base for x in tt for v in x[2:])
        if prof not in fi:
            fi[prof] = len(out['profiles'])
            out['profiles'].append(prof)
        out['trips'].append([t['trip_id'], t.get('trip_short_name') or '', pi[pk], fi[prof], base, t['service_id']])
    used = {t[5] for t in out['trips']}
    days = ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')
    for c in rows(z, 'calendar.txt'):
        if c['service_id'] in used:
            out['services'][c['service_id']] = dict(days=''.join(c[d] for d in days), start=c['start_date'], end=c['end_date'], add=[], cut=[])
    for c in rows(z, 'calendar_dates.txt'):
        if c['service_id'] in used:
            s = out['services'].setdefault(c['service_id'], dict(days='0000000', start='0', end='0', add=[], cut=[]))
            s['add' if c['exception_type'] == '1' else 'cut'].append(c['date'])
    print(f"{key}: {len(out['trips'])} trips, {len(out['patterns'])} patterns, {len(out['stations'])} stations, "
          f"{patched} tracks pieced together, farthest stop from its track {worst:.0f} m, timetable runs {min(s['start'] for s in out['services'].values())} to {max(s['end'] for s in out['services'].values())}")
    return out


if __name__ == '__main__':
    data = [agency(*a.split('=', 1)) for a in sys.argv[2:]]
    json.dump(data, open(sys.argv[1], 'w'), separators=(',', ':'), ensure_ascii=False)
