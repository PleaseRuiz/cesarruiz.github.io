"""Write scenery/places.json: the towns, waters and heights that the map names, beside its stations.

  python -I tools/build_places.py PLACES.pkl [--out scenery]

PLACES.pkl holds the place names of the Bay Area from the public Overture Maps files (theme divisions/type=division): a pickled list of
dicts with geometry (a WKB point), names, subtype and population. Only the towns' positions are taken from it; which places are named,
how strongly, and where the waters, islands and heights lie is the hand-checked list below.

Each entry: name, p [lon, lat], kind (town, water, height, island, land), rank (0 seen from afar .. 3 only close up), and side where the
name does not stand in the middle of its point.
"""
import argparse, json, os, pickle, struct

TOWNS = {
    0: ['Oakland', 'San Jose', 'Sacramento', 'Santa Rosa'],
    1: ['Berkeley', 'Fremont', 'Palo Alto', 'Vallejo', 'Napa', 'Livermore', 'Concord', 'Hayward', 'San Mateo', 'San Rafael', 'Petaluma', 'Fairfield', 'Santa Cruz', 'Gilroy', 'Davis'],
    2: ['Richmond', 'Alameda', 'San Leandro', 'Walnut Creek', 'Redwood City', 'Mountain View', 'Sunnyvale', 'Santa Clara', 'Novato', 'Half Moon Bay', 'Sausalito', 'Pacifica', 'Morgan Hill', 'Sonoma', 'Benicia', 'Milpitas',
        'Tracy', 'Vacaville'],
    3: ['Mill Valley', 'Tiburon', 'Emeryville', 'Cupertino', 'Los Gatos', 'Martinez', 'Orinda', 'Danville', 'Pleasanton', 'Newark', 'Foster City', 'Brisbane', 'Crockett'],
}
OTHERS = [  # name, lon, lat, kind, rank
    ('Stockton', -121.290, 37.958, 'town', 0), ('San Francisco', -122.513, 37.766, 'town', 0), ('Pacific Ocean', -122.90, 37.42, 'water', 0), ('San Francisco Bay', -122.262, 37.665, 'water', 1), ('San Pablo Bay', -122.405, 38.062, 'water', 1), ('Suisun Bay', -122.060, 38.065, 'water', 2),
    ('Golden Gate', -122.497, 37.814, 'water', 1), ('Monterey Bay', -121.93, 36.80, 'water', 1), ('Richardson Bay', -122.481, 37.872, 'water', 3), ('Tomales Bay', -122.8955, 38.1625, 'water', 2),
    ('Drakes Bay', -122.92, 37.99, 'water', 2), ('Bodega Bay', -123.02, 38.275, 'water', 2), ('Carquinez Strait', -122.175, 38.041, 'water', 3), ('Lake Berryessa', -122.225, 38.585, 'water', 2),
    ('Lake Merritt', -122.2575, 37.8035, 'water', 3), ('San Leandro Bay', -122.217, 37.752, 'water', 3),
    ('Mount Diablo', -121.9142, 37.8816, 'height', 1), ('Mount Tamalpais', -122.5775, 37.9291, 'height', 1), ('Mount Hamilton', -121.6431, 37.3419, 'height', 2), ('Mount Saint Helena', -122.6333, 38.6694, 'height', 2),
    ('Loma Prieta', -121.8439, 37.1111, 'height', 2), ('San Bruno Mountain', -122.4358, 37.6866, 'height', 3), ('Montara Mountain', -122.4771, 37.5630, 'height', 3), ('Mission Peak', -121.8807, 37.5125, 'height', 3),
    ('Twin Peaks', -122.4476, 37.7525, 'height', 3), ('Mount Umunhum', -121.8980, 37.1605, 'height', 3),
    ('Angel Island', -122.4300, 37.8610, 'island', 3), ('Alcatraz', -122.4230, 37.8267, 'island', 3), ('Treasure Island', -122.3710, 37.8245, 'island', 3), ('Farallon Islands', -123.0020, 37.6985, 'island', 1),
    ('Mare Island', -122.2790, 38.0950, 'island', 3),
    ('Point Reyes', -122.955, 38.060, 'land', 1), ('Marin Headlands', -122.512, 37.836, 'land', 3), ('Santa Cruz Mountains', -122.160, 37.265, 'land', 2), ('Diablo Range', -121.560, 37.440, 'land', 1),
    ('Napa Valley', -122.385, 38.445, 'land', 2), ('Sonoma Valley', -122.505, 38.345, 'land', 3), ('Livermore Valley', -121.830, 37.705, 'land', 3), ('Central Valley', -121.250, 38.250, 'land', 1), ('The Delta', -121.590, 38.090, 'land', 2),
    ('Golden Gate Park', -122.4830, 37.7694, 'land', 3), ('Presidio', -122.4662, 37.7989, 'land', 3),
]
SIDE = {'San Francisco': 'right'}  # names that end at their point: the city is full of lines, so its name stands over the ocean beside it


def main():
    p = argparse.ArgumentParser(); p.add_argument('places'); p.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'scenery'))
    args = p.parse_args(); best = {}
    for r in pickle.load(open(args.places, 'rb')):
        name, people = r['names']['primary'], r['population'] or 0
        if r['subtype'] == 'locality' and people >= best.get(name, (0,))[0]:  # two towns may share a name: the larger one is meant
            best[name] = (people, *struct.unpack('<dd' if r['geometry'][0] else '>dd', r['geometry'][5:21]))
    out, missing = [], []
    for rank, names in TOWNS.items():
        for name in names:
            if name in best:
                out.append({'name': name, 'p': [round(x, 4) for x in best[name][1:]], 'kind': 'town', 'rank': rank})
            else:
                missing.append(name)
    out += [{'name': n, 'p': [x, y], 'kind': kind, 'rank': rank} for n, x, y, kind, rank in OTHERS]
    for x in out:
        if x['name'] in SIDE:
            x['side'] = SIDE[x['name']]
    with open(os.path.join(args.out, 'places.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(out)} places' + (f'; not found: {", ".join(missing)}' if missing else ''))


main()
