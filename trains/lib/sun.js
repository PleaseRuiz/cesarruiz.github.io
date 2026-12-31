// Where the sun is over the Bay, and so how dark it is. Good to about half a degree.
import { RAD } from './geo.js';

/** Height above the horizon and compass direction (0 north, 90 east), both in degrees. */
export function sun(t, lat = 37.8, lon = -122.3) {
  const d = t / 86400 - 10957.5, g = (357.529 + .98560028 * d) * RAD, L = (280.459 + .98564736 * d + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * RAD, e = (23.439 - 3.6e-7 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const h = ((18.697374558 + 24.06570982441908 * d) * 15 + lon) * RAD - ra, p = lat * RAD;
  const height = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(h));
  const way = Math.atan2(-Math.sin(h), Math.tan(dec) * Math.cos(p) - Math.sin(p) * Math.cos(h));
  return { height: height / RAD, way: (way / RAD + 360) % 360 };
}

/** 0 in full day, 1 at night, easing between while the sun goes from 5 degrees above the horizon to 8 below. */
export function darkness(t) { const x = Math.max(0, Math.min(1, (5 - sun(t).height) / 13)); return x * x * (3 - 2 * x); }
