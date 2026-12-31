// The strip's numbers against the engine's own answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SYSTEMS } from '../lib/look.js';
import { runsOn, out } from '../lib/engine.js';
import { frozen } from './frozen.js';
import { dayOf, clock } from '../lib/time.js';
import { strip, through, STEP, SLOTS } from '../lib/day.js';

const at = (ymd, h) => dayOf(ymd).zero + h * 3600;

test('the strip counts what the map draws, all day, on every railroad', () => {
  for (const look of SYSTEMS) {
    const sys = frozen(look.key);
    for (const ymd of ['20270113', '20261225', '20270116']) {
      const list = through(sys, at(ymd, 12)), { from } = strip(at(ymd, 12)); assert.equal(list.length, SLOTS);
      for (let i = 0; i < SLOTS; i += 7) { const t = from + i * STEP; assert.equal(list[i], out(runsOn(sys, t), t).length, `${look.key} ${ymd} ${clock(t)}`); }
    }
  }
});

test('one in the morning belongs to the evening before; days with a clock change stay whole', () => {
  assert.equal(strip(at('20270114', 1)).ymd, '20270113'); assert.equal(strip(at('20270114', 3.01)).ymd, '20270114'); assert.equal(clock(strip(at('20270114', 12)).from), '3:00 AM');
  for (const ymd of ['20270314', '20271107']) { const s = strip(at(ymd, 12)); assert.equal(s.ymd, ymd); assert.equal(s.to - s.from, SLOTS * STEP); }
});

test('every moment lies on its own strip, also in the nights when the clocks change', () => {
  for (const [a, b] of [['20270313', '20270315'], ['20271106', '20271108'], ['20261222', '20261223']]) for (let t = dayOf(a).zero; t < dayOf(b).zero; t += 600) {
    const { from, to } = strip(t); assert.ok(t >= from && t <= to + 3600, clock(t)); if (t > to) assert.equal(a, '20271106'); // one hour a year is longer than its strip
  }
});
