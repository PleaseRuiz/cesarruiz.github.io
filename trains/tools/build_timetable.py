"""Turn the railroads' published timetables (GTFS zips) into trains/data/*.json, one file per system.

    python3 -I trains/tools/build_timetable.py                  download every timetable, rebuild every file
    python3 -I trains/tools/build_timetable.py --only bart,muni just these
    python3 -I trains/tools/build_timetable.py --from DIR       use DIR/<name>.zip instead of downloading (names in SOURCES)
    python3 -I trains/tools/build_timetable.py --out DIR        write somewhere else

Standard library only. A new file replaces the old one only if it covers today and its trains follow their tracks (check). If a line,
or a large share of the trains or stations, is gone from it (doubts), the old file stays for a week, in case it was a mistake; if they
are still gone then, it was meant. tools/doubts.json remembers since when. A line that SOURCES asks for by name must be there, though: it was
renamed, most likely, and then no waiting helps. A timetable published ahead of its first day waits: until
that day the old file is the right one. Whatever is refused, the reason is printed and the exit code is 1.

What a file holds:
  until     last date of each source's timetable (a system can have two sources, such as two ferry companies)
  routes    [short name, colour, long name, kind, source]  kind: metro, rail, tram, streetcar, cable, ferry, shuttle
  stations  [name, lon, lat, id, rank, official name]      rank: 0 label from afar, 1 ordinary, 2 street stop (label close up)
  shapes    [[lon, lat], ...]                              tracks
  patterns  {route, shape, to, stops, ids, d, from?, on?}  stations called at, the railroad's own stop ids, metres along the track;
                                                           from / on: where the train came from / goes on to beyond the map
            {noentry?, noexit?}                            which of its stops let nobody get on / nobody get off (1st stop is 0)
  profiles  [arrive, depart, arrive, depart, ...]          seconds after the first arrival
  services  {id: {days: 'MTWTFSS' as 1s and 0s, start, end, add: [dates], cut: [dates]}}
  trips     [trip id, train number, pattern, profile, first arrival (seconds after midnight), service id]
"""
import csv, datetime, io, json, math, os, re, sys, tempfile, urllib.parse, urllib.request, zipfile

R = 6371008.8
MAP = (-123.6, 36.6, -120.95, 38.95)  # long-distance trains are kept only between their stops inside this box
TRILLIUM = 'https://data.trilliumtransit.com/gtfs/%s/%s.zip'
BART = 'https://www.bart.gov/schedules/developers/gtfs'  # lists the zip in force and, near a change, the next one

# System -> its files. Each file: name, address, route types to keep, and optionally the only routes to keep (long names).
SOURCES = {
    'bart': [('bart', BART, '012', None)],
    'caltrain': [('caltrain', TRILLIUM % (('caltrain-ca-us',) * 2), '012', None)],
    'smart': [('smart', TRILLIUM % (('smart-ca-us',) * 2), '012', None)],
    'amtrak': [('amtrak', 'https://content.amtrak.com/content/gtfs/GTFS.zip', '2', ('Capitol Corridor', 'California Zephyr', 'Coast Starlight')),
               ('sanjoaquins', TRILLIUM % (('sanjoaquins-ca-us',) * 2), '2', None)],
    'muni': [('muni', 'https://muni-gtfs.apps.sfmta.com/data/muni_gtfs-current.zip', '05', None)],
    'vta': [('vta', 'https://gtfs.vta.org/gtfs_vta.zip', '0', None)],
    'ferry': [('gg', 'https://realtime.goldengate.org/gtfsstatic/GTFSTransitData.zip', '4', None),
              ('weta', TRILLIUM % ('sfbayferry-ca-us', 'sfbayferry-ca-us'), '4', None)],
}
TOLERANCE = {'muni': 2, 'vta': 2, 'ferry': 10}  # metres a drawn track may differ from the published one (others: 4)
# The City of San Francisco asks that anything made from its data carry this notice.
NOTES = {'muni': 'Reproduced with permission granted by the City and County of San Francisco. The information has been provided by means of a '
                 'nonexclusive, limited, and revocable license granted by the City and County of San Francisco. The City and County of San Francisco '
                 'does not guarantee the accuracy, adequacy, completeness or usefulness of any information. The City and County of San Francisco '
                 'provides this information "as is," without warranty of any kind, express or implied, including but not limited to warranties of '
                 'merchantability or fitness for a particular purpose, and assumes no responsibility for anyone\'s use of the information.'}

# --- names ----------------------------------------------------------------------------------------------------
RENAME = {  # (system, official name) -> name on the map. Two stops with one name, close together, become one station.
    'bart': {'San Francisco International Airport': 'SFO', 'Oakland International Airport': 'OAK Airport', '12th Street / Oakland City Center': '12th St Oakland',
             '19th Street Oakland': '19th St Oakland', 'Berryessa / North San Jose': 'Berryessa', 'Dublin / Pleasanton': 'Dublin / Pleasanton',
             'Pleasant Hill / Contra Costa Centre': 'Pleasant Hill', 'Warm Springs / South Fremont': 'Warm Springs', '16th Street / Mission': '16th St Mission',
             '24th Street / Mission': '24th St Mission', 'Civic Center / UN Plaza': 'Civic Center', 'Powell Street': 'Powell St', 'Montgomery Street': 'Montgomery St'},
    'amtrak': {'Santa Clara - Great America Amtrak Station': 'Great America', 'Santa Clara, CA - Great America': 'Great America', 'Santa Clara University': 'Santa Clara',
               'Santa Clara Great America': 'Great America', 'Oakland Coliseum': 'Coliseum', 'Oakland Coliseum/Airport': 'Coliseum', 'Chicago Union': 'Chicago', 'Chicago Union Station': 'Chicago'},
    'vta': {'Mckee Station': 'McKee', 'Bayshore Nasa Station': 'Bayshore/NASA', 'Saint James Station': 'St James'},
    'ferry': {'Main Street Alameda Ferry Terminal': 'Alameda Main St', 'Alameda Seaplane Lagoon Ferry Terminal': 'Seaplane Lagoon', 'Harbor Bay Ferry Terminal': 'Harbor Bay',
              'Oakland Ferry Terminal': 'Jack London Square', 'Alameda Bohol Circle Immigrant Park Dock': 'Bohol Circle', 'Oakland Jack London Square Water Shuttle Dock': 'Oakland Water Shuttle',
              'Richmond Ferry Terminal': 'Richmond Ferry', 'South San Francisco Ferry Terminal': 'South SF Ferry', 'Vallejo Ferry Terminal': 'Vallejo', 'Mare Island Ferry Terminal': 'Mare Island'},
    'muni': {'Judah/La Playa/Ocean Beach': 'Ocean Beach', 'Wawona/46th Ave /SF Zoo': 'SF Zoo', '47th Ave & Cutler Ave': 'SF Zoo', 'Balboa Park BART/Mezzanine Level': 'Balboa Park',
             'San Jose Ave & Geneva Ave': 'Balboa Park', 'San Jose Ave & Niagra Ave': 'Balboa Park', '19th Ave & Holloway/SF State': 'SF State', '19th Ave & Winston/Stonestown': 'Stonestown',
             '19th Ave & Winston Dr': 'Stonestown', 'UCSF / Chase Center (16th St)': 'Chase Center / UCSF', 'UCSF / Chase Center (16th Street)': 'Chase Center / UCSF',
             'UCSF Medical Center (Mariposa)': 'UCSF Medical Center', 'Ocean Ave/CCSF Pedestrian Bridge': 'City College', 'West Portal/Sloat/St Francis Circle': 'St Francis Circle',
             'Church St & Duboce Ave': 'Duboce & Church', 'Don Chee Way/Steuart St': 'Ferry Building', 'The Embarcadero & Ferry Building': 'Ferry Building',
             'Jones St & Beach St': "Fisherman's Wharf", '17th St & Castro St': '17th & Castro', '17th St & Noe St': '17th & Castro', 'Duboce St/Noe St/Duboce Park': 'Duboce Park',
             'Ulloa St & Lenox Way': 'West Portal', 'Ulloa St & West Portal Ave': 'West Portal', '4th St & King St': '4th & King', 'King St & 4th St': '4th & King',
             'Fourth Street & Brannan Northbound': '4th & Brannan', '4th & Brannan Southbound': '4th & Brannan', 'Chinatown - Rose Pak Station': 'Chinatown (Rose Pak)',
             'Union Square/Market St Station Northbound': 'Union Square', 'Union Square/Market St Station Southbound': 'Union Square', 'Sunset Tunnel East Portal': 'Sunset Tunnel East',
             'Yerba Buena/Moscone Station Northbound': 'Yerba Buena / Moscone', 'Yerba Buena/Moscone Station Southbound': 'Yerba Buena / Moscone',
             'Third Street/Gilman/Paul': '3rd & Gilman', 'Third Street/Hudson/Innes': '3rd & Hudson', 'Third Street/Kirkwood/La Salle': '3rd & Kirkwood',
             'Third Street/Oakdale/Palou': '3rd & Oakdale', 'Third Street/Revere/Shafter': '3rd & Revere', 'San Jose Ave/Glen Park Station': 'Glen Park',
             'Orizaba Ave & Broad St': 'Broad & Orizaba', 'Broad St & Orizaba Ave': 'Broad & Orizaba', 'Duboce Ave & Church St': 'Duboce & Church', 'Right Of Way/18th St': 'Church & 18th', 'Hyde St & Jackson St': 'Jackson & Hyde'},
}
LINES = {('muni', k): v for k, v in dict(J='J Church', K='K Ingleside', L='L Taraval', M='M Ocean View', N='N Judah', T='T Third Street', F='F Market & Wharves', CA='California cable car',
                                         PH='Powell–Hyde cable car', PM='Powell–Mason cable car').items()}
AFAR = {  # stations labelled when the whole Bay is in view
    'bart': 'Richmond|12th St Oakland|Walnut Creek|Antioch|Dublin / Pleasanton|Fremont|Berryessa|SFO|Embarcadero|Daly City', 'caltrain': 'San Francisco|Palo Alto|San Jose Diridon|Gilroy|San Mateo|Redwood City',
    'smart': 'Larkspur|Petaluma Downtown|Santa Rosa Downtown|Windsor', 'amtrak': 'Sacramento|Davis|Martinez|Stockton|Auburn|Salinas',
    'muni': '', 'vta': 'Mountain View|Alum Rock|Santa Teresa|Winchester', 'ferry': 'Vallejo|Sausalito|Larkspur|SF Ferry Building',
}
STREET = {'muni': r'^(?!(Embarcadero|Montgomery|Powell|Civic Center|Van Ness|Church|Castro|Forest Hill|West Portal|Union Square|Yerba Buena.*|Chinatown.*|4th & King|Balboa Park|'
                  r"SF Zoo|SF State|Stonestown|Ocean Beach|Chase Center.*|Fisherman's Wharf|Ferry Building|Cable Car Museum|City College|Glen Park)$)"}


def tidy(key, name):
    """The railroad's name for a stop, as a passenger would say it."""
    n = re.sub(r'\s+', ' ', name).strip()
    if n in RENAME.get(key, {}):
        return RENAME[key][n]
    if key == 'muni':
        if 'Cable Car Museum' in n or n in ('Washington St & Mason St', 'Mason St & Jackson St'):
            return 'Cable Car Museum'
        n = re.sub(r'^Metro | Station( ?/?(Downtown|Downtn|Outbound|Outbd))?$', '', n)
        n = re.sub(r'^Right Of Way/', '', n).replace('Third Street', '3rd').replace('The Embarcadero', 'Embarcadero')
        if '&' in n:
            n = re.sub(r'(/| / ).*$', '', n)
            n = re.sub(r' (St|Street|Blvd)\b', '', n)
        return n
    if key == 'ferry':
        n = re.sub(r' Ferry (Landing|Terminal)$|-No Service.*$', '', n)
        return 'SF Ferry Building' if re.match(r'San Francisco(-Gate| Ferry Building)', n) else n
    if key == 'amtrak':
        n = re.sub(r', CA\b', '', n)
        n = re.sub(r' (Amtrak|Station|Amtrak Station)$', '', re.sub(r' Amtrak Station$', '', n))
        n = re.sub(r'^Stockton (Robert|San).*', lambda m: 'Stockton Cabral' if m[1] == 'Robert' else 'Stockton', re.sub(r'^Oakland - Jack London.*', 'Oakland', re.sub(r'^Sacramento.*', 'Sacramento', n)))
        return RENAME['amtrak'].get(n, n)
    return n.replace(' Caltrain Station', '').replace(' Station', '').replace('SMART ', '').replace(' SMART', '')


def kind(key, r):
    if key == 'bart':
        return 'shuttle' if r['route_type'] == '0' or 'Grey' in r['route_short_name'] else 'metro'
    if key == 'muni':
        return {'5': 'cable'}.get(r['route_type'], 'streetcar' if r['route_short_name'] == 'F' else 'tram')
    if key == 'vta':
        return 'streetcar' if 'Trolley' in r['route_long_name'] + r['route_short_name'] else 'tram'
    return 'ferry' if key == 'ferry' else 'rail'


# --- geometry -------------------------------------------------------------------------------------------------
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


def simplify(pts, tol):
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


# --- reading the zips -----------------------------------------------------------------------------------------
def table(z, name):
    if name not in z.namelist():
        return []
    rd = csv.reader(io.TextIOWrapper(z.open(name), 'utf-8-sig'), skipinitialspace=True)
    head = [h.strip() for h in next(rd)]
    return (dict(zip(head, r)) for r in rd if r)


def secs(t):
    h, m, s = t.strip().split(':')
    return int(h) * 3600 + int(m) * 60 + int(s)


def shift(ymd, n):
    return (datetime.date(int(ymd[:4]), int(ymd[4:6]), int(ymd[6:])) + datetime.timedelta(days=n)).strftime('%Y%m%d')


def behind(zone):
    """Seconds to add to this railroad's clock to get California's. Both sides change to summer time on the same dates."""
    return {'America/Los_Angeles': 0, 'US/Pacific': 0, 'America/New_York': -10800, 'America/Chicago': -7200}[zone]


def read(key, files):
    """All trips of a system from all its zips, with every id made unique to its own zip."""
    stops, routes, trips, raw, cal = {}, {}, [], {}, {}
    for n, (z, types, only) in enumerate(files):
        zone = behind(next(iter(table(z, 'agency.txt')))['agency_timezone'].strip())
        rt = {r['route_id']: r for r in table(z, 'routes.txt') if r['route_type'] in types and (not only or r['route_long_name'] in only)}
        lost = sorted(set(only or ()) - {r['route_long_name'] for r in rt.values()})
        if lost or not rt:  # renamed, most likely. Waiting a week would not help, so this keeps the present file until somebody has looked
            raise ValueError(f"its file has no line called {' or '.join(lost)}. Put the new name, or if it has ended none, into SOURCES in tools/build_timetable.py" if lost else 'its file has no trains or boats in it')
        for r in rt.values():
            routes[(key == 'bart' or n, r['route_id'])] = r
        for s in table(z, 'stops.txt'):
            stops.setdefault((n, s['stop_id']), s)
        mine = {}
        for t in table(z, 'trips.txt'):
            if t['route_id'] in rt and t.get('trip_headsign') != 'Not in Service':
                mine[t['trip_id']] = dict(id=t['trip_id'], no=t.get('trip_short_name') or '', route=(key == 'bart' or n, t['route_id']), head=t.get('trip_headsign') or '',
                                          shape=(n, t['shape_id']) if t.get('shape_id') else None, svc=(n, t['service_id']), file=n, source=0 if key == 'bart' else n, times=[])
        rd = csv.reader(io.TextIOWrapper(z.open('stop_times.txt'), 'utf-8-sig'), skipinitialspace=True)
        head = [h.strip() for h in next(rd)]
        ti, ai, di, si, qi = (head.index(h) for h in ('trip_id', 'arrival_time', 'departure_time', 'stop_id', 'stop_sequence'))
        closed = [(n + 1, head.index(h)) for n, h in enumerate(('pickup_type', 'drop_off_type')) if h in head]  # 1: nobody gets on, 2: nobody gets off
        for r in rd:
            t = mine.get(r[ti]) if r else None
            if t and (r[ai].strip() or r[di].strip()):
                t['times'].append((int(r[qi]), (n, r[si]), secs(r[ai].strip() or r[di]) + zone, secs(r[di].strip() or r[ai]) + zone, sum(b for b, k in closed if r[k:k + 1] == ['1'])))
        trips += mine.values()
        want = {t['shape'] for t in mine.values()}
        for r in table(z, 'shapes.txt'):
            if (n, r['shape_id']) in want:
                raw.setdefault((n, r['shape_id']), []).append((int(r['shape_pt_sequence']), float(r['shape_pt_lon']), float(r['shape_pt_lat'])))
        days = ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')
        for c in table(z, 'calendar.txt'):
            cal[(n, c['service_id'])] = dict(days=''.join(c[d] for d in days), start=c['start_date'], end=c['end_date'], add=[], cut=[])
        for c in table(z, 'calendar_dates.txt'):
            s = cal.setdefault((n, c['service_id']), dict(days='0000000', start='0', end='0', add=[], cut=[]))
            s['add' if c['exception_type'] == '1' else 'cut'].append(c['date'])
    if key == 'bart':  # this timetable and the next can overlap: the later file takes over on the day it starts
        for n in range(1, len(files)):
            day = starts(files[n][0])
            for (m, _), c in cal.items():
                if m < n:
                    c['end'], c['add'] = min(c['end'], shift(day, -1)), [d for d in c['add'] if d < day]
    return stops, routes, trips, raw, cal


def starts(z):
    return min(c['start_date'] for c in table(z, 'calendar.txt'))


# --- one system -----------------------------------------------------------------------------------------------
def system(key, files):
    stops, routes, trips, raw, cal = read(key, files)
    tol = TOLERANCE.get(key, 4)
    out = dict(key=key, until=[], routes=[], stations=[], shapes=[], patterns=[], profiles=[], services={}, trips=[])
    if key in NOTES:
        out['note'] = NOTES[key]
    ri, si, st, pi, fi, sv, group, worst, pieces, patched = {}, {}, {}, {}, {}, {}, [], (0, ''), {}, 0
    hidden = {i for i, s in stops.items() if 'NOT A PUBLIC STOP' in s['stop_name']}

    def pos(i):
        return [float(stops[i]['stop_lon']), float(stops[i]['stop_lat'])]

    def parent(i):
        p = (i[0], stops[i].get('parent_station'))
        return p if p[1] and p in stops else i

    def called(i):
        return tidy(key, stops[parent(i)]['stop_name'])

    def station(i):
        """The map's station for a stop: its parent, or the nearby station that already has the same name."""
        i = parent(i)
        if i not in st:
            name = called(i)
            for k, g in enumerate(group):
                if g[0] == name and hav(pos(i), g[1][0]) < 450:
                    st[i] = k
                    g[1].append(pos(i))
                    break
            else:
                st[i] = len(group)
                group.append((name, [pos(i)], i[1], re.sub(r'\s+', ' ', stops[i]['stop_name']).strip()))
        return st[i]

    def patch(ids):
        """No usable track in the feed: join the pieces other trips use between the same stations (straight if none does)."""
        line = [pos(ids[0])]
        for a, b in zip(ids, ids[1:]):
            line += pieces.get((station(a), station(b))) or (pieces.get((station(b), station(a))) or [])[::-1] or [pos(b)]
        return line

    ready = []
    for t in trips:
        tt = []
        for x in sorted(t['times']):
            if x[1] in hidden:
                continue
            if tt and station(tt[-1][1]) == station(x[1]):
                tt[-1] = tt[-1][:3] + (x[3], tt[-1][4] & x[4])  # listed twice while the train reverses: one stop
            else:
                tt.append(x)
        if len(tt) < 2:
            continue
        t['first'], t['last'] = called(tt[0][1]), called(tt[-1][1])
        if key == 'amtrak':  # keep the longest run of stops on the map
            runs, cur = [], []
            for x in tt:
                if MAP[0] <= pos(x[1])[0] <= MAP[2] and MAP[1] <= pos(x[1])[1] <= MAP[3]:
                    cur.append(x)
                else:
                    runs.append(cur)
                    cur = []
            keep = max(runs + [cur], key=len)
            if len(keep) < 2:
                continue
            t['cutstart'], t['cutend'] = keep[0] is not tt[0], keep[-1] is not tt[-1]
            tt = keep
        t['tt'] = tt
        ready.append(t)
    # Two passes: trips whose own track fits their stops come first, so the rest can borrow from them.
    good, rough = {}, {}
    for t in ready:
        ids = tuple(x[1] for x in t['tt'])
        k = (t['shape'], ids)
        if k not in good:
            if t['shape'] in raw and t['shape'] not in rough:
                rough[t['shape']] = simplify([p[1:] for p in sorted(raw[t['shape']])], 30)
            q = rough.get(t['shape'], [])
            good[k] = len(q) > 1 and all(min(seg(pos(i), a, b)[0] for a, b in zip(q, q[1:])) < 600 for i in ids)
        t['fits'] = good[k]
    ready.sort(key=lambda t: not t['fits'])
    seen, drawn, ends = set(), {}, {}
    for t in ready:
        tt, r = t['tt'], routes[t['route']]
        if t['route'] not in ri:
            ri[t['route']] = len(out['routes'])
            short = r['route_short_name'] or r['route_long_name']
            out['routes'].append([short, '#' + (r['route_color'].strip() or '5b6b73').lower(), LINES.get((key, short)) or re.sub(r'\s+', ' ', r['route_long_name'] or short).strip(), kind(key, r), t['source']])
        ids = tuple(x[1] for x in tt)
        cutstart, cutend = t.get('cutstart', False), t.get('cutend', False)
        sk = (t['shape'], ids[0], ids[-1]) if t['fits'] else ids
        if sk not in si:
            patched += not t['fits']
            pts = simplify([p[1:] for p in sorted(raw[t['shape']])] if t['fits'] else patch(ids), tol)
            if t['fits']:  # published tracks can run on for miles past the ends of a trip
                d, _ = place([pos(i) for i in ids], pts)
                end = sum(hav(a, b) for a, b in zip(pts, pts[1:]))
                if d[0] > 500 or end - d[-1] > 500:
                    pts = cut(pts, max(0, d[0] - 150), min(end, d[-1] + 150))
            if key == 'ferry':  # and stop short of some docks
                pts = [pos(ids[0]), *pts, pos(ids[-1])]
            pts = [[round(x, 5), round(y, 5)] for x, y in pts]
            pts = [p for k, p in enumerate(pts) if not k or p != pts[k - 1]]
            same = drawn.setdefault(json.dumps(pts), len(out['shapes']))
            if same == len(out['shapes']):
                out['shapes'].append(pts)
            si[sk] = same
        to = t['last']
        if t['first'] == t['last']:  # a round trip: name the places it visits
            to = ' and '.join(dict.fromkeys(called(i) for i in ids[1:-1])) or to
        noentry = tuple(k for k, x in enumerate(tt) if x[4] & 1 and (cutend or k < len(tt) - 1))  # some trains only let people off at the end of a long way, or only on at its start
        noexit = tuple(k for k, x in enumerate(tt) if x[4] & 2 and (cutstart or k))
        pk = (t['route'], sk, ids, to, noentry, noexit)
        if pk not in pi:
            line = out['shapes'][si[sk]]
            d, w = place([pos(i) for i in ids], line)
            if t['fits']:
                for i in range(len(ids) - 1):
                    pieces.setdefault((station(ids[i]), station(ids[i + 1])), cut(line, d[i], d[i + 1]))
            worst = max(worst, (w, r['route_short_name'] or r['route_long_name']))
            pi[pk] = len(out['patterns'])
            p = dict(route=ri[t['route']], shape=si[sk], to=to, stops=[station(i) for i in ids], ids=[i[1] for i in ids], d=d)
            if cutstart:
                p['from'] = t['first']
            if cutend:
                p['on'] = t['last']
            if noentry:
                p['noentry'] = noentry
            if noexit:
                p['noexit'] = noexit
            out['patterns'].append(p)
        base = tt[0][2]
        prof = tuple(v - base for x in tt for v in x[2:4])
        if prof not in fi:
            fi[prof] = len(out['profiles'])
            out['profiles'].append(prof)
        late = base // 86400 if base < 0 or base >= 108000 else 0  # a train from Chicago gets here two days after it set out: count from the day it arrives
        base -= late * 86400
        svc = t['svc'] + (late,)
        if svc not in sv:
            sv[svc] = str(len(sv))
            c = cal[t['svc']]
            days = c['days'][-late % 7:] + c['days'][:-late % 7] if late else c['days']
            out['services'][sv[svc]] = dict(days=days, start=shift(c['start'], late) if c['start'] != '0' else '0', end=shift(c['end'], late) if c['end'] != '0' else '0',
                                            add=sorted(shift(x, late) for x in c['add']), cut=sorted(shift(x, late) for x in c['cut']))
        if (t['file'], t['id']) in seen:
            raise ValueError('trip listed twice: ' + t['id'])
        seen.add((t['file'], t['id']))
        c = out['services'][sv[svc]]
        ends[t['source']] = max(ends.get(t['source'], '0'), c['end'], *c['add'])
        out['trips'].append([t['id'], t['no'], pi[pk], fi[prof], base, sv[svc]])
    out['until'] = [ends.get(n, '0') for n in range(max(ends) + 1)]
    street, afar = re.compile(STREET.get(key, r'^$')), re.compile('^(' + AFAR[key] + ')$')
    for name, where, sid, official in group:
        rank = 0 if afar.match(name) and AFAR[key] else 2 if street.match(name) else 1
        lon, lat = (sum(p[k] for p in where) / len(where) for k in (0, 1))
        out['stations'].append([name, round(lon, 5), round(lat, 5), sid, rank] + ([official] if official != name else []))
    used = {k for p in out['patterns'] for k in p['stops']}
    if len(used) != len(out['stations']):  # stops only seen outside the map: renumber without them
        keep = sorted(used)
        new = {old: i for i, old in enumerate(keep)}
        out['stations'] = [out['stations'][i] for i in keep]
        for p in out['patterns']:
            p['stops'] = [new[i] for i in p['stops']]
    out['stats'] = dict(patched=patched, worst=round(worst[0]), worst_on=worst[1])
    return out


# --- checks and downloads -------------------------------------------------------------------------------------
def on(s, ymd):
    dow = datetime.date(int(ymd[:4]), int(ymd[4:6]), int(ymd[6:])).weekday()
    return ymd not in s['cut'] and (ymd in s['add'] or (s['days'][dow] == '1' and s['start'] <= ymd <= s['end']))


def busiest(d, today):
    """Trains on the busiest of the next seven days."""
    return max(sum(1 for t in d['trips'] if on(d['services'][t[5]], shift(today, n))) for n in range(7))


def running(d, part, ymd):
    """Whether one of a file's sources has any train on a day."""
    return any(on(d['services'][s], ymd) for s in {t[5] for t in d['trips'] if d['routes'][d['patterns'][t[2]]['route']][4] == part})


def begins(new, old, today):
    """The first day of a timetable that was published ahead of time. Until then the present file is the right one."""
    for part, end in enumerate(old['until'] if old else []):
        if part < len(new['until']) and not running(new, part, today) and (end < today or running(old, part, today)):
            for n in range(1, 120):
                if running(new, part, shift(today, n)):
                    return shift(today, n)
    return None


def lines(d, today):
    """{line: its trains on the busiest of the next seven days}, without the extra trains of big events."""
    out = {}
    for n in range(7):
        day = {}
        for t in d['trips']:
            r = d['routes'][d['patterns'][t[2]]['route']]
            if on(d['services'][t[5]], shift(today, n)) and not r[0].startswith('Event'):
                day[r[0] or r[2]] = day.get(r[0] or r[2], 0) + 1
        for k, v in day.items():
            out[k] = max(out.get(k, 0), v)
    return out


def doubts(new, old, today):
    """What the present file has and a new one lacks: {what: how it reads}. It may be meant, or a mistake."""
    out, was, now = {}, lines(old, today), lines(new, today)
    for k, v in was.items():
        if now.get(k, 0) < v / 2:
            out['line ' + k] = f'{k} has {now.get(k, 0)} trains on its busiest coming day, the present file has {v}'
    if busiest(new, today) < busiest(old, today) / 2:
        out['trains'] = f'{busiest(new, today)} trains on the busiest coming day, the present file has {busiest(old, today)}'
    if len(new['stations']) < len(old['stations']) * .85:
        out['stations'] = f"{len(new['stations'])} stations, the present file has {len(old['stations'])}"
    return out


def check(new, today):
    """Reasons never to use a new file. An empty list means it is sound."""
    bad = []
    for p in new['patterns']:
        if any(b <= a for a, b in zip(p['d'], p['d'][1:])) or len(p['d']) != len(p['stops']):
            bad.append(f"stops out of order on the way to {p['to']}")
    if new['stats']['worst'] > 700:
        bad.append(f"a stop is {new['stats']['worst']} m from its track ({new['stats']['worst_on']})")
    if not busiest(new, today):
        bad.append('no trains in the next seven days: the file does not cover today')
    return bad


def get(url):
    q = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (compatible; timetable-builder/2)'})
    with urllib.request.urlopen(q, timeout=120) as r:
        return r.read()


def zips(name, url, folder):
    """The zip files for one source: from a folder, or downloaded. BART's page can list two (this timetable and the next)."""
    if folder:
        return [zipfile.ZipFile(os.path.join(folder, f)) for f in sorted(os.listdir(folder)) if re.fullmatch(re.escape(name) + r'(_\w+)?\.zip', f)]
    if name == 'bart':
        links = dict.fromkeys(re.findall(r'href="([^"]*google_transit[^"]*\.zip)"', get(url).decode('utf-8', 'replace')))
        return sorted((zipfile.ZipFile(io.BytesIO(get(urllib.parse.urljoin(url, x)))) for x in links), key=starts)
    return [zipfile.ZipFile(io.BytesIO(get(url)))]


def main(argv):
    here = os.path.dirname(os.path.abspath(__file__))
    opt = {'--from': None, '--out': os.path.join(os.path.dirname(here), 'data'), '--only': ','.join(SOURCES), '--today': None, '--doubts': os.path.join(here, 'doubts.json')}
    while argv:
        if argv[0] not in opt or len(argv) < 2:
            sys.exit(__doc__)
        opt[argv[0]] = argv[1]
        argv = argv[2:]
    today = opt['--today'] or datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-8))).strftime('%Y%m%d')
    os.makedirs(opt['--out'], exist_ok=True)
    held = json.load(open(opt['--doubts'])) if os.path.exists(opt['--doubts']) else {}  # {system: {'since': day, 'gone': [what]}}
    before, failed = json.dumps(held), 0
    for key in opt['--only'].split(','):
        path = os.path.join(opt['--out'], key + '.json')
        try:
            files = [(z, types, only) for name, url, types, only in SOURCES[key] for z in zips(name, url, opt['--from'])]
            new = system(key, files)
            old = json.load(open(path)) if os.path.exists(path) else None
            first = begins(new, old, today)
            if first:
                print(f'{key}: its next timetable is out and starts on {first}. The present file stays until then.')
                continue
            bad = check(new, today)
            gone = doubts(new, old, today) if old and not bad else {}
            if not bad and not gone:
                held.pop(key, None)
            elif gone:
                known = held.get(key, {})
                if set(gone) <= set(known.get('gone', [])) and known['since'] <= shift(today, -6):
                    print(f"{key}: still so after a week, so it is taken as meant: {'; '.join(gone.values())}")
                    held.pop(key)
                else:
                    held[key] = dict(since=known['since'] if set(gone) == set(known.get('gone', [])) else today, gone=sorted(gone))
                    bad = list(gone.values()) + ['this file is used from next week on if they are still gone then']
        except Exception as e:  # one railroad's trouble must not stop the others
            bad, new = [f'{type(e).__name__}: {e}'], None
        if bad:
            failed += 1
            print(('::error::' if os.environ.get('GITHUB_ACTIONS') else '') + f"{key}: NOT updated. " + '; '.join(bad[:4]))  # GitHub shows such a line in red, at the top
            continue
        s = new.pop('stats')
        text = json.dumps(new, separators=(',', ':'), ensure_ascii=False)
        with open(path + '.part', 'w') as f:
            f.write(text)
        os.replace(path + '.part', path)
        print(f"{key}: {len(new['trips'])} trips ({busiest(new, today)} on the busiest coming day), {len(new['patterns'])} patterns, {len(new['stations'])} stations, "
              f"{s['patched']} tracks pieced together, farthest stop from its track {s['worst']} m, runs to {', '.join(new['until'])}, {len(text) // 1000} KB")
    if json.dumps(held) != before:
        with open(opt['--doubts'], 'w') as f:
            f.write(json.dumps(held, indent=1) + '\n')
    return failed


if __name__ == '__main__':
    sys.exit(1 if main(sys.argv[1:]) else 0)
