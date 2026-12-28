"""Bundle small map tiles into files that hold what is looked at together, so that the page needs few requests and fetches little it does not show.

A pack is: the 4 bytes 'BAY1', the header's length (4 bytes, little endian), a JSON header {"z/x/y": [offset, length], ...},
then the tiles one after another; offsets count from the end of the header. map/packs.js reads them.
scenery/index.json lists every set of tiles: {set: {type, tileSize, minzoom, maxzoom, bounds, cuts, packs: {key: [file, bytes]}, ...}}.
Cuts are the zooms at which new packs begin. With [8, 9] every tile of zoom 8 is a pack of its own, every tile of zoom 9 makes one with all those
below it, and what lies above zoom 8 is together in pack 'o' (the overview).
A pack's file name ends in a few letters worked out from its content, so a changed pack has a new address and browsers may keep the old one for good.
"""
import hashlib, json, os, struct


def write(folder, name, tiles, *, cuts, **facts):
    """tiles: {(z, x, y): bytes}. facts: type, tileSize, bounds and anything else the page should know. Replaces the set `name` in folder/index.json."""
    groups = {}
    for (z, x, y), data in sorted(tiles.items()):
        cut = max((c for c in cuts if c <= z), default=None)
        key = 'o' if cut is None else f'{cut}/{x >> (z - cut)}/{y >> (z - cut)}'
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
    index[name] = dict(facts, minzoom=min(zs), maxzoom=max(zs), cuts=cuts, packs=listed)
    json.dump(index, open(path, 'w'), separators=(',', ':'), sort_keys=True)
    return sum(b for _, b in listed.values())
