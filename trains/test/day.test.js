// The strip's numbers against the engine's own answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SYSTEMS } from '../lib/look.js';
import { system, runsOn, out } from '../lib/engine.js';
import { dayOf, clock } from '../lib/time.js';
import { strip, through, STEP, SLOTS } from '../lib/day.js';

const at = (ymd, h) => dayOf(ymd).zero + h * 3600;

test('the strip counts what the map draws, all day, on every railroad', () => {
  for (const look of SYSTEMS) {
    const sys = system(look, JSON.parse(readFileSync(new URL(`../data/${look.key}.json`, import.meta.url))));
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
