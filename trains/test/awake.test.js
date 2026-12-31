// The screen that stays on during a ride: ui/awake.js with a made-up browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { awake } from '../ui/awake.js';

function browser({ says = () => true } = {}) {
  const on = {}, listen = { addEventListener: (k, f) => (on[k] ||= []).push(f) }, b = { t: 0, asked: 0, lit: 0, riding: false, fire: k => on[k].forEach(f => f()), rest: () => new Promise(r => setTimeout(r)) };
  const request = async kind => {
    assert.equal(kind, 'screen'); b.asked++; if (!says()) throw Error('NotAllowedError'); if (b.doc.hidden) throw Error('NotAllowedError');
    const ends = [], h = { addEventListener: (k, f) => ends.push(f), release: async () => { if (h.off) return; h.off = true; b.lit--; ends.forEach(f => f()); } }; b.lit++; b.last = h; return h;
  };
  b.doc = { hidden: false, ...listen }; b.look = awake(() => b.riding, { nav: { wakeLock: { request } }, doc: b.doc, win: listen, now: () => b.t }); return b;
}

test('the screen is kept on during a ride, once, and let go after it', async () => {
  const b = browser(); b.look(); await b.rest(); assert.equal(b.asked, 0);
  b.riding = true; b.look(); b.look(); await b.rest(); b.look(); await b.rest(); assert.deepEqual([b.asked, b.lit], [1, 1]);
  b.riding = false; b.look(); await b.rest(); assert.equal(b.lit, 0);
  b.riding = true; b.look(); b.riding = false; b.look(); await b.rest(); await b.rest(); assert.equal(b.lit, 0, 'off again before the browser had answered');
});

test('it comes back with the page, ends half an hour after the last touch, and does not nag a browser that says no', async () => {
  const b = browser(); b.riding = true; b.look(); await b.rest();
  b.doc.hidden = true; await b.last.release(); b.fire('visibilitychange'); await b.rest(); assert.equal(b.lit, 0); b.doc.hidden = false; b.fire('visibilitychange'); await b.rest(); assert.equal(b.lit, 1);
  b.t = 1700e3; b.look(); await b.rest(); assert.equal(b.lit, 1); b.t = 1900e3; b.look(); await b.rest(); assert.equal(b.lit, 0); b.fire('pointerdown'); await b.rest(); assert.equal(b.lit, 1);
  let yes = false; const c = browser({ says: () => yes }); c.riding = true; for (let i = 0; i < 9; i++) { c.look(); await c.rest(); } assert.equal(c.asked, 1); yes = true; c.fire('pointerdown'); await c.rest(); assert.equal(c.lit, 1);
  const none = awake(() => true, { nav: {}, doc: { addEventListener() {} }, win: { addEventListener() {} }, now: () => 0 }); await none(); // a browser that has no such thing
});
