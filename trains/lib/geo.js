// Distances and positions along a track. Points are [longitude, latitude]; distances are metres.
export const RAD = Math.PI / 180, M = 111195; // metres in a degree of latitude

export function hav(a, b) {
  const p = a[1] * RAD, q = b[1] * RAD, x = Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin((b[0] - a[0]) * RAD / 2) ** 2;
  return 12742017.6 * Math.asin(Math.sqrt(x));
}

/** A track ready for use: its points, the distance of each point from the start, and its length. */
export function measure(line) {
  const cum = new Float64Array(line.length);
  for (let i = 1; i < line.length; i++) cum[i] = cum[i - 1] + hav(line[i - 1], line[i]);
  return { line, cum, len: cum[cum.length - 1] };
}

/**
 * The railroads' shapes hop some metres sideways, or back and forth, where a stop is marked beside the line. A train is longer than such a hop and would be
 * drawn folded. So such a piece, or up to three of them in a row, is turned into the direction of the line around it. Distances along the track stay as they were.
 * stub: some shapes begin or end at the station's door instead of on the rails. Up to so many metres of that are laid along the rails too.
 */
export function straighten(track, stub = 0) {
  const { cum } = track, line = [...track.line], step = (a, b) => [(b[0] - a[0]) * Math.cos(a[1] * RAD), b[1] - a[1]], turn = ([a, b], [c, d]) => Math.abs(Math.atan2(a * d - b * c, a * c + b * d)) / RAD;
  for (let i = 1; i < line.length - 2; i++) for (let j = i + 1; j < Math.min(i + 4, line.length - 1); j++) {
    const long = cum[j] - cum[i], z = line[i - 1], a = line[i], b = line[j], c = line[j + 1], into = step(z, a); if (long > 30) break;
    if (!(long > 0) || turn(into, step(line[j - 1], b)) < 35 || turn(into, step(b, c)) > 35) continue;
    const [e, n] = step(z, c), h = Math.hypot(e, n) || 1, x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2; for (let k = i; k <= j; k++) { const d = (cum[k] - cum[i] - long / 2) / M / h; line[k] = [x + e * d / Math.cos(y * RAD), y + n * d]; }
    break;
  }
  const last = line.length - 1; for (const [end, by] of [[0, 1], [last, -1]]) for (let j = end + by; j > 0 && j < last && Math.abs(cum[j] - cum[end]) <= stub; j += by) {
    const a = line[j], out = step(line[j + by], a), h = Math.hypot(...out); const off = turn(out, step(a, line[end])); if (Math.abs(cum[j + by] - cum[j]) < 100 || off < 45 || off > 150) continue;
    for (let k = end; k !== j; k += by) { const d = Math.abs(cum[j] - cum[k]) / M / h; line[k] = [a[0] + out[0] * d / Math.cos(a[1] * RAD), a[1] + out[1] * d]; }
    break;
  }
  return { ...track, line };
}

/** The point at distance d, the direction of travel there (e east, n north, a unit vector) and the index of the point before it. */
export function at(track, d) {
  const { line, cum, len } = track; d = Math.max(0, Math.min(len, d)); let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const m = lo + hi >> 1; cum[m] <= d ? lo = m : hi = m; }
  const a = line[lo], b = line[hi], t = (d - cum[lo]) / (cum[hi] - cum[lo] || 1), e = (b[0] - a[0]) * Math.cos(a[1] * RAD), n = b[1] - a[1], h = Math.hypot(e, n) || 1;
  return { p: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])], e: e / h, n: n / h, i: lo };
}

/** A point moved some metres east and north. */
export const shift = (p, east, north) => [p[0] + east / (M * Math.cos(p[1] * RAD)), p[1] + north / M];

/** The place on a track nearest to q, as [metres off the track, distance along it]. */
export function nearest(track, q) {
  let best = [1e9, 0]; const k = Math.cos(q[1] * RAD) * M, { line, cum } = track;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], bx = (b[0] - a[0]) * k, by = (b[1] - a[1]) * M, px = (q[0] - a[0]) * k, py = (q[1] - a[1]) * M;
    const t = Math.max(0, Math.min(1, (px * bx + py * by) / (bx * bx + by * by || 1))), m = Math.hypot(px - t * bx, py - t * by);
    if (m < best[0]) best = [m, cum[i - 1] + t * (cum[i] - cum[i - 1])];
  }
  return best;
}
