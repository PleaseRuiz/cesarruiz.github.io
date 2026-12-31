// Dates and clock times in California, whatever the visitor's own time zone. Times are seconds since 1970 everywhere.
const TZ = 'America/Los_Angeles';
const LA = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const CLOCK = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const DAY = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' });
const parts = t => Object.fromEntries(LA.formatToParts(t * 1000).map(p => [p.type, p.value]));

/** The calendar day at time t: date 'YYYYMMDD', weekday (Monday 0), and the moment timetable hours count from (noon minus 12 hours). */
export function serviceDay(t) { const p = parts(t); return dayOf(p.year + p.month + p.day); }

/** The same for a date string. */
export function dayOf(ymd) {
  const u = Date.UTC(+ymd.slice(0, 4), ymd.slice(4, 6) - 1, +ymd.slice(6), 20) / 1000; // always midday-ish in California
  return { ymd, dow: (new Date(u * 1000).getUTCDay() + 6) % 7, zero: u - (parts(u).hour - 12) * 3600 - 43200 };
}

const utc = (ymd, n = 0) => Date.UTC(+ymd.slice(0, 4), ymd.slice(4, 6) - 1, ymd.slice(6) - n);
/** The date n days before (or after, if negative). */
export const back = (ymd, n) => new Date(utc(ymd, n)).toISOString().slice(0, 10).replace(/-/g, '');
/** Days from one date to a later one. */
export const days = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);

export const clock = t => CLOCK.format(t * 1000);     // 8:42 PM
export const date = t => DAY.format(t * 1000);        // Thu, Dec 24
export const hour = t => { const p = parts(t); return +p.hour + p.minute / 60; }; // 20.7
