// Reads GTFS-realtime (a protobuf format) with no library: only the fields this page uses.
const Live = (() => {
  // Returns {fieldNumber: [values]}. Varints are Numbers (signed), length-delimited fields are byte arrays.
  function fields(b) {
    const out = {}, v = new DataView(b.buffer, b.byteOffset, b.byteLength); let i = 0;
    const varint = () => { let r = 0n, s = 0n, c; do { c = b[i++]; if (c === undefined) throw Error('cut short'); r |= BigInt(c & 127) << s; s += 7n; } while (c & 128); return Number(BigInt.asIntN(64, r)); };
    while (i < b.length) {
      const k = varint(), f = k >> 3, w = k & 7; let x;
      if (w === 0) x = varint();
      else if (w === 1) { x = v.getFloat64(i, true); i += 8; }
      else if (w === 5) { x = v.getFloat32(i, true); i += 4; }
      else if (w === 2) { const n = varint(); if (i + n > b.length) throw Error('cut short'); x = b.subarray(i, i + n); i += n; }
      else throw Error('not a GTFS-realtime message');
      (out[f] ||= []).push(x);
    }
    return out;
  }
  const text = a => a ? new TextDecoder().decode(a[0]) : '', sub = a => a ? fields(a[0]) : {}, num = a => a ? a[0] : undefined;
  function parse(bytes) {
    const m = fields(bytes), trips = new Map();
    for (const e of (m[2] || []).map(fields)) {
      const u = e[3] && fields(e[3][0]), v = e[4] && fields(e[4][0]), t = sub((u || v || {})[1]), id = text(t[1]);
      if (!id) continue;
      const r = trips.get(id) || { stops: [] }; trips.set(id, r);
      r.date = text(t[3]) || r.date; r.cancelled = num(t[4]) === 3;
      if (u) for (const s of (u[2] || []).map(fields)) {
        const a = sub(s[2]), d = sub(s[3]);
        r.stops.push({ id: text(s[4]), arr: num(a[2]), dep: num(d[2]), late: num(a[1]) ?? num(d[1]) });
      }
      if (v && v[2]) { const p = fields(v[2][0]); r.at = [num(p[2]), num(p[1])]; r.time = num(v[5]); }
    }
    return { time: num(sub(m[1])[3]), trips };
  }
  async function get(url) {
    const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw Error('HTTP ' + r.status);
    return parse(new Uint8Array(await r.arrayBuffer()));
  }
  // BART's open departures board lists, per station, minutes to each departure and seconds late. A departure belongs to
  // the timetabled train of the same colour, bound for the same place, due there at about (now + minutes - late). How late
  // it runs is then worked out from the minutes: BART's own "late" figure leaves small delays out.
  function board(json, t, g, runs) {
    const trips = new Map(), miss = [], spot = new Map(g.stations.map((s, i) => [s[3], i]));
    for (const st of json.root.station) for (const e of st.etd || []) for (const x of e.estimate) {
      const i = spot.get(st.abbr), end = spot.get(e.abbreviation), late = +x.delay || 0, due = t + (+x.minutes || 0) * 60 - late; let best = [240];
      for (const r of runs) {
        if (g.routes[r.pat.route][0].split('-')[0].toUpperCase() !== x.color) continue;
        const k = r.pat.stops.indexOf(i); if (k < 0 || r.pat.stops.indexOf(end) <= k) continue;
        const off = Math.abs(r.base + r.prof[2 * k + 1] - due); if (off < best[0]) best = [off, r, k];
      }
      if (!best[1]) { miss.push([st.abbr, e.abbreviation, x]); continue; }
      const [, r, k] = best, id = r.trip[0], rep = trips.get(id) || { stops: [], date: r.ymd, cancelled: true }; trips.set(id, rep);
      rep.cancelled &&= x.cancelflag === '1'; if (x.cancelflag !== '1') rep.stops.push({ id: r.pat.ids[k], k, late: t + (+x.minutes || 0) * 60 - (r.base + r.prof[2 * k + 1]) });
    }
    // Whole minutes jump about, so average the next few stations and move only part of the way from the last answer.
    const past = g.past || new Map(); g.past = new Map();
    for (const [id, rep] of trips) {
      const near = rep.stops.sort((a, b) => a.k - b.k).slice(0, 5), old = past.get(id); if (!near.length) continue;
      let late = near.reduce((a, s) => a + s.late, 0) / near.length;
      if (Math.abs(late - old) < 120) late = old + .3 * (late - old);
      g.past.set(id, late);
      for (const s of rep.stops) s.late = late;
    }
    return { time: t, trips, miss };
  }
  async function bart(url, g, runs) {
    const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw Error('HTTP ' + r.status);
    return board(await r.json(), Date.now() / 1000, g, runs());
  }
  return { get, bart, board, parse };
})();
