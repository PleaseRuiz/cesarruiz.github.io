// How busy a day is, for the strip along the bottom: how many vehicles each railroad has out, from 3 in the morning to 3 the next.
import { runsOn } from './engine.js';
import { back, dayOf, serviceDay } from './time.js';

export const STEP = 300, SLOTS = 288; // five minutes, a whole day of them

/** The day a moment belongs to on the strip: before 3 AM it is still the day before. from and to are in seconds since 1970. */
export function strip(t) {
  let { ymd } = serviceDay(t - 10800), from = dayOf(ymd).zero + 10800;
  if (t < from) { ymd = back(ymd, 1); from = dayOf(ymd).zero + 10800; } // the night the clocks go back has an hour more than its strip: it stays with the old day
  return { ymd, from, to: from + SLOTS * STEP };
}

const kept = new WeakMap();
/** Vehicles out at each of the 288 moments of the strip that holds t, by the timetable alone. */
export function through(sys, t) {
  const { ymd, from, to } = strip(t); let days = kept.get(sys); if (!days) kept.set(sys, days = new Map()); if (days.has(ymd)) return days.get(ymd);
  const change = new Int32Array(SLOTS + 1), out = new Uint16Array(SLOTS), slot = x => Math.max(0, Math.min(SLOTS, x));
  for (const r of runsOn(sys, from + 43200)) if (r.end > from && r.start < to) { change[slot(Math.floor((r.start - 60 - from) / STEP) + 1)]++; change[slot(Math.ceil((r.end + 40 - from) / STEP))]--; }
  for (let i = 0, n = 0; i < SLOTS; i++) out[i] = n += change[i];
  if (days.size > 8) days.delete(days.keys().next().value); days.set(ymd, out); return out;
}
