// The day along the bottom: how many trains are out from 3 AM to 3 AM, the time shown, and the controls to move through it.
import { html, fill, say, mark } from './dom.js';
import { through, strip, SLOTS, STEP } from '../lib/day.js';
import { clock as say12, date, serviceDay, dayOf, back } from '../lib/time.js';

const HOURS = [[0, '3 AM'], [3, '6 AM'], [6, '9 AM'], [9, 'Noon'], [12, '3 PM'], [15, '6 PM'], [18, '9 PM'], [21, 'Midnight'], [24, '3 AM']], LONG = SLOTS * STEP;

/** root: the panel; clock: lib/clock.js; heard(): whether any railroad reports live; moved(): the visitor chose another time or pace. */
export function dayStrip({ root, clock, heard, moved }) {
  const $ = s => root.querySelector(s), ribbon = $('.ribbon'), canvas = $('canvas'), time = $('.now .num'), day = $('.date span'), go = $('.go'), live = $('[data-pace=live]'), play = $('[data-pace=play]');
  let systems = [], drawn = '', pace = 1, held = null;
  fill($('.hours'), HOURS.map(([h, s], n) => html`<span class="${n % 2 ? 'odd' : ''}" style="left:${h / .24}%">${s}</span>`));

  function draw(t) {
    const { from, ymd } = strip(t), { width, height } = ribbon.getBoundingClientRect(), k = Math.min(devicePixelRatio || 1, 2), key = [ymd, width, height, ...systems.map(s => s.key)].join(); if (key === drawn || !width) return; drawn = key;
    const g = canvas.getContext('2d'), W = canvas.width = Math.round(canvas.clientWidth * k), H = canvas.height = Math.round(canvas.clientHeight * k), all = systems.map(s => through(s, from + 43200)), top = Math.max(1, ...Array.from({ length: SLOTS }, (_, i) => all.reduce((n, a) => n + a[i], 0))), base = new Float32Array(SLOTS);
    all.forEach((a, j) => { // each railroad stands on the one before it
      g.fillStyle = systems[j].look.color; g.beginPath(); const y = v => H - v / top * H, x = i => i / SLOTS * W;
      for (let i = 0; i < SLOTS; i++) { const v = y(base[i] + a[i]); g.lineTo(x(i), v); g.lineTo(x(i + 1), v); } for (let i = SLOTS; i--;) { const v = Math.min(H, y(base[i]) + (j ? .6 : 0)); g.lineTo(x(i + 1), v); g.lineTo(x(i), v); base[i] += a[i]; } g.fill();
    });
  }

  const drag = t => { clock.set(t); clock.play(0); moved(); }; // time stands still under the finger
  const press = {
    live() { clock.goLive(); pace = 1; }, play() { clock.play(clock.speed ? 0 : pace); },
    before: () => shiftDay(1), after: () => shiftDay(-1),
  };
  function shiftDay(n) { const t = clock.now(), d = serviceDay(t), to = dayOf(back(d.ymd, n)).zero + (t - d.zero), speed = clock.speed; clock.set(to); clock.play(speed); }
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-pace]'); if (!b) return; const p = b.dataset.pace;
    if (press[p]) press[p](); else if (!(clock.live && p === '1')) { pace = +p; clock.play(pace); }
    moved();
  });
  const at = e => { const r = ribbon.getBoundingClientRect(); return strip(held.t).from + Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * LONG / 60) * 60; };
  ribbon.addEventListener('pointerdown', e => { if (e.button) return; ribbon.setPointerCapture(e.pointerId); held = { t: clock.now(), speed: clock.speed }; drag(at(e)); });
  ribbon.addEventListener('pointermove', e => { if (held) drag(at(e)); });
  const drop = () => { if (!held) return; const { speed } = held; held = null; clock.play(speed); moved(); }; ribbon.addEventListener('pointerup', drop); ribbon.addEventListener('pointercancel', drop);
  ribbon.addEventListener('keydown', e => {
    const by = { ArrowLeft: -300, ArrowRight: 300, ArrowDown: -300, ArrowUp: 300, PageDown: -3600, PageUp: 3600 }[e.key], t = clock.now(), { from, to } = strip(t), speed = clock.speed;
    const goal = by ? Math.round((t + by) / 300) * 300 : e.key === 'Home' ? from : e.key === 'End' ? to - 60 : null; if (goal === null) return; e.preventDefault(); clock.set(goal); clock.play(speed); moved();
  });

  return {
    /** The railroads that are on, in the legend's order. */
    show(list) { systems = list; drawn = ''; },
    tick(t) {
      draw(t); const { from } = strip(t), x = Math.max(0, Math.min(1, (t - from) / LONG)), now = (clock.real() - from) / LONG, is = clock.live;
      ribbon.style.setProperty('--x', (100 * x).toFixed(3) + '%'); ribbon.style.setProperty('--now', (100 * now).toFixed(3) + '%'); ribbon.classList.toggle('away', !is && now > 0 && now < 1);
      say(time, say12(t)); say(day, date(t)); mark(ribbon, 'aria-valuenow', Math.round((t - from) / 60)); mark(ribbon, 'aria-valuetext', `${say12(t)}, ${date(t)}`);
      live.classList.toggle('on', is); say(live, is && heard() ? 'Live' : 'Now'); mark(live, 'aria-label', !is ? 'Back to now' : heard() ? 'Live' : 'Now, by the timetable'); say(play, clock.speed || held?.speed ? 'Pause' : 'Play'); for (const b of go.querySelectorAll('.num')) mark(b, 'aria-pressed', (clock.speed || pace) === +b.dataset.pace);
    },
  };
}
