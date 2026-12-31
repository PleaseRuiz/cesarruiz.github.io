import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bytes, json } from '../lib/get.js';

const body = (...parts) => new ReadableStream({ async start(c) { for (const p of parts) { if (p === 'wait') await new Promise(() => {}); if (p === 'cut') return c.error(new TypeError('cut')); c.enqueue(new TextEncoder().encode(p)); } c.close(); } });
/** A server that gives these answers, one after the other. */
const server = (...answers) => { const s = async (url, { signal }) => { s.asked++; s.signals.push(signal); const a = answers.shift(); if (a instanceof Error) throw a; return a instanceof Promise ? a : new Response(...[].concat(a)); }; s.asked = 0; s.signals = []; return s; };
const quick = { idle: .06, waits: [0, 0, 0] };

test('a file that comes in pieces arrives whole', async () => {
  assert.deepEqual(await json('x', { ...quick, get: server([body('{"a":', '[1,2]', '}')]) }), { a: [1, 2] });
});

test('a broken connection, a busy server and a file cut in the middle each get another try', async () => {
  const get = server(new TypeError('no network'), ['busy', { status: 503 }], [body('{"a"', 'cut')], [body('{"a":1}')]);
  assert.deepEqual(await json('x', { ...quick, get }), { a: 1 }); assert.equal(get.asked, 4);
});

test('one that falls silent, before the first byte or later, is given up and asked for again', async () => {
  const get = server(new Promise(() => {}), [body('{"a"', 'wait')], [body('{"a":2}')]);
  assert.deepEqual(await json('x', { ...quick, get }), { a: 2 }); assert.deepEqual(get.signals.map(s => s.aborted), [true, true, false]);
});

test('a slow file that keeps coming is not given up', async () => {
  const slow = new ReadableStream({ async start(c) { for (const p of ['1', '2', '3', '4', '5']) { await new Promise(r => setTimeout(r, 35)); c.enqueue(new TextEncoder().encode(p)); } c.close(); } }), get = server([slow]);
  assert.equal(await json('x', { ...quick, get }), 12345); assert.equal(get.asked, 1);
});

test('after the last try it fails, and what does not exist is not asked for twice', async () => {
  const dead = server(...Array.from({ length: 9 }, () => new TypeError('no network'))); await assert.rejects(bytes('x', { ...quick, get: dead }), /no network/); assert.equal(dead.asked, 4);
  const none = server(['', { status: 404 }], ['']); await assert.rejects(bytes('x', { ...quick, get: none }), /404/); assert.equal(none.asked, 1);
});
