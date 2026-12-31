"""Rehearses the weekly refresh with small made-up timetables, no internet needed:  python3 -I trains/test/refresh.py"""
import contextlib
import importlib.util
import io
import json
import os
import sys
import tempfile
import zipfile

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('build', os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tools', 'build_timetable.py'))
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)


def feed(path, start, end, trains=20, stops=('Larkspur', 'San Rafael', 'Petaluma Downtown', 'Santa Rosa Downtown', 'Windsor'), other=6, called='Express', kind=2):
    """A railroad of two lines on one track, as a GTFS zip: an hour from end to end, a train every half hour. other: how many of the trains are the second line's, called: its name."""
    at = [(-122.51 - k * .05, 37.95 + k * .1) for k in range(len(stops))]
    clock = lambda s: f'{s // 3600:02}:{s % 3600 // 60:02}:00'
    files = {
        'agency.txt': ['agency_name,agency_timezone', 'Made up,America/Los_Angeles'],
        'routes.txt': ['route_id,route_type,route_short_name,route_long_name,route_color', f'r,{kind},M,Main line,00663A', f'q,{kind},X,{called},E31837'],
        'stops.txt': ['stop_id,stop_name,stop_lon,stop_lat'] + [f's{k},{n},{x:.4f},{y:.4f}' for k, (n, (x, y)) in enumerate(zip(stops, at))],
        'trips.txt': ['trip_id,route_id,service_id,trip_headsign,shape_id'] + [f"t{i},{'q' if i < other else 'r'},all,{stops[-1]},a" for i in range(trains)],
        'stop_times.txt': ['trip_id,arrival_time,departure_time,stop_id,stop_sequence'] + [','.join((f't{i}', clock(c := 21600 + i * 1800 + k * 900), clock(c), f's{k}', str(k))) for i in range(trains) for k in range(len(stops))],
        'shapes.txt': ['shape_id,shape_pt_sequence,shape_pt_lon,shape_pt_lat'] + [f'a,{k},{x:.4f},{y:.4f}' for k, (x, y) in enumerate(at)],
        'calendar.txt': ['service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', f'all,1,1,1,1,1,1,1,{start},{end}'],
    }
    with zipfile.ZipFile(path, 'w') as z:
        for name, rows in files.items():
            z.writestr(name, '\n'.join(rows) + '\n')


with tempfile.TemporaryDirectory() as tmp:
    out, src = os.path.join(tmp, 'data'), lambda key: os.path.join(tmp, key + '.zip')

    def refresh(today, only='smart'):
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            failed = build.main(['--from', tmp, '--out', out, '--only', only, '--today', today, '--doubts', os.path.join(tmp, 'doubts.json')])
        return failed, said.getvalue(), {k: json.load(open(os.path.join(out, k + '.json'))) for k in only.split(',') if os.path.exists(os.path.join(out, k + '.json'))}

    feed(src('smart'), '20260901', '20270110')
    failed, said, now = refresh('20261229')
    assert not failed and now['smart']['until'] == ['20270110'] and len(now['smart']['trips']) == 20, said

    feed(src('smart'), '20270111', '20270630', trains=22)
    failed, said, now = refresh('20270105')
    assert not failed and 'starts on 20270111' in said and now['smart']['until'] == ['20270110'], 'a timetable published early waits: ' + said
    failed, said, now = refresh('20270111')
    assert not failed and now['smart']['until'] == ['20270630'] and len(now['smart']['trips']) == 22, 'and is used from its first day: ' + said

    feed(src('smart'), '20270111', '20270630', trains=9)
    failed, said, now = refresh('20270118')
    assert failed == 1 and len(now['smart']['trips']) == 22, 'a file that lost most of its trains is not used: ' + said
    feed(src('smart'), '20270111', '20270630', trains=22, stops=('Larkspur', 'Santa Rosa Downtown', 'Windsor'))
    failed, said, now = refresh('20270118')
    assert failed == 1 and len(now['smart']['stations']) == 5, 'nor one that lost its stations: ' + said
    feed(src('smart'), '20270111', '20270630', trains=22, other=0)
    failed, said, now = refresh('20270118')
    assert failed == 1 and 'X has 0 trains' in said and len(now['smart']['routes']) == 2, 'nor one that lost a line, though it has as many trains: ' + said
    failed, said, now = refresh('20270120')
    assert failed == 1 and len(now['smart']['routes']) == 2, 'two days later it still waits: ' + said
    failed, said, now = refresh('20270125')
    assert not failed and len(now['smart']['routes']) == 1, 'a week later it is taken as meant: ' + said
    feed(src('smart'), '20270111', '20270630', trains=22)
    failed, said, now = refresh('20270126')
    assert not failed and len(now['smart']['routes']) == 2 and json.load(open(os.path.join(tmp, 'doubts.json'))) == {}, 'and it may come back: ' + said
    feed(src('smart'), '20270111', '20270630', trains=24, stops=('Larkspur', 'San Rafael', 'Petaluma Station', 'Santa Rosa Downtown', 'Windsor'))
    failed, said, now = refresh('20270127')
    assert not failed and now['smart']['stations'][2][0] == 'Petaluma', 'a new name is fine: ' + said
    failed, said, now = refresh('20270712')
    assert failed == 1 and len(now['smart']['trips']) == 24, 'one that has run out is reported, and kept until there is a new one: ' + said

    build.SOURCES['smart'] = [('smart', '', '2', ('Main line', 'Express'))]  # as for Amtrak, only these lines are wanted, by name
    feed(src('smart'), '20270111', '20270630', trains=24)
    failed, said, now = refresh('20270127')
    assert not failed and len(now['smart']['routes']) == 2, said
    feed(src('smart'), '20270111', '20270630', trains=24, called='Fast line')
    for day in ('20270128', '20270204', '20270211'):
        failed, said, now = refresh(day)
        assert failed == 1 and 'no line called Express' in said and len(now['smart']['routes']) == 2, 'a line that got a new name is never dropped, however long it takes: ' + said
    feed(src('smart'), '20270111', '20270630', kind=3)
    build.SOURCES['smart'] = [('smart', '', '2', None)]
    failed, said, now = refresh('20270211')
    assert failed == 1 and 'no trains' in said and len(now['smart']['trips']) == 24, 'nor is a railroad whose file holds only buses: ' + said

    open(src('smart'), 'w').write('<html>Down for maintenance</html>')
    feed(src('caltrain'), '20270111', '20270630', trains=30)
    failed, said, now = refresh('20270128', 'smart,caltrain')
    assert failed == 1 and len(now['smart']['trips']) == 24 and len(now['caltrain']['trips']) == 30, 'one railroad in trouble does not stop another: ' + said
    assert not [f for f in os.listdir(out) if f.endswith('.part')]
print('The refresh does what it should.')
