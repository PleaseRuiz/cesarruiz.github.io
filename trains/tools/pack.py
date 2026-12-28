"""Bundle many small map tiles into a few files, so the page needs dozens of requests instead of thousands.

A pack is: the 4 bytes 'BAY1', the header's length (4 bytes, little endian), a JSON header {"z/x/y": [offset, length], ...},
then the tiles one after another; offsets count from the end of the header. map/packs.js reads them.
scenery/index.json lists every set of tiles: {set: {type, tileSize, minzoom, maxzoom, bounds, split, packs: {key: [file, bytes]}, ...}}.
Tiles at zooms below `split` are all in pack 'o' (the overview); deeper tiles are in the pack named after the tile at zoom `split` above them.
A pack's file name ends in a few letters worked out from its content, so a changed pack has a new address and browsers may keep the old one for good.
"""
import hashlib, json, os, struct


def write(folder, name, tiles, *, split, **facts):
    """tiles: {(z, x, y): bytes}. facts: type, tileSize, bounds and anything else the page should know. Replaces the set `name` in folder/index.json."""
    groups = {}
    for (z, x, y), data in sorted(tiles.items()):
        key = 'o' if z < split else f'{split}/{x >> (z - split)}/{y >> (z - split)}'
        groups.setdefault(key, []).append((f'{z}/{x}/{y}', data))
    os.makedirs(os.path.join(folder, name), exist_ok=True)
    for old in os.listdir(os.path.join(folder, name)):
        if old.endswith('.pack'):
            os.remove(os.path.join(folder, name, old))
    listed = {}
    for key, group in groups.items():
        head, at = {}, 0
        for k, data in group:
            head[k] = [at, len(data)]
            at += len(data)
        h = json.dumps(head, separators=(',', ':')).encode()
        body = b'BAY1' + struct.pack('<I', len(h)) + h + b''.join(d for _, d in group)
        file = f"{name}/{key.replace('/', '-')}-{hashlib.sha256(body).hexdigest()[:8]}.pack"
        with open(os.path.join(folder, file), 'wb') as f:
            f.write(body)
        listed[key] = [file, len(body)]
    path = os.path.join(folder, 'index.json')
    index = json.load(open(path)) if os.path.exists(path) else {}
    zs = [z for z, _, _ in tiles]
    index[name] = dict(facts, minzoom=min(zs), maxzoom=max(zs), split=split, packs=listed)
    json.dump(index, open(path, 'w'), separators=(',', ':'), sort_keys=True)
    return sum(b for _, b in listed.values())
