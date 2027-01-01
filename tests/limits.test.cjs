'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getEventListeners } = require('node:events');
const { setImmediate: nextTurn } = require('node:timers/promises');
const { createLimiter, normalizeLimits, shouldRetry, retryDelay } = require('../desktop/limits.cjs');

// Drive both the monotonic clock and the limiter's timer queue, so these
// checks are independent of CI scheduling and machine speed.
function clock(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  return async ms => {
    now += ms;
    t.mock.timers.tick(ms);
    await nextTurn();
  };
}

test('saved limits retain each valid field and fill missing or damaged preferences', () => {
  const defaults = { concurrent: 3, connections: 4, speed: 0, retries: 3 };
  for (const value of [null, undefined, 'none', [], { concurrent: 0, connections: 3, speed: -1, retries: 6 }]) {
    assert.deepEqual(normalizeLimits(value), defaults);
  }
  assert.deepEqual(normalizeLimits({ concurrent: 8, speed: 512, retries: '0', extra: 9 }),
    { ...defaults, concurrent: 8, speed: 512 });
  const copy = normalizeLimits();
  copy.speed = 123;
  assert.deepEqual(normalizeLimits(), defaults);
});

test('live settings require supported whole numbers for every field', () => {
  for (const config of [
    { concurrent: 1, connections: 1, speed: 0, retries: 0 },
    { concurrent: 2, connections: 2, speed: 16, retries: 5 },
    { concurrent: 8, connections: 8, speed: 1_000_000, retries: 1 }
  ]) assert.deepEqual(normalizeLimits(config, true), config);
  const config = normalizeLimits();
  for (const [key, invalid] of Object.entries({
    concurrent: [0, 9, 1.5], connections: [0, 3, 5, 16], speed: [-1, 15, 1_000_001, NaN], retries: [-1, 6]
  })) {
    for (const value of [...invalid, undefined, '1', false, null]) {
      assert.throws(() => normalizeLimits({ ...config, [key]: value }, true), /Choose/);
    }
  }
  assert.throws(() => normalizeLimits({}, true), /simultaneous/);
});

test('the speed cap is shared and a short chunk completes ahead of a long chunk', async t => {
  const tick = clock(t);
  const limiter = createLimiter(100);
  const order = [];
  const large = limiter.wait(90_000).then(() => order.push('large'));
  const small = limiter.wait(10_000).then(() => order.push('small'));
  await tick(199);
  assert.deepEqual(order, []);
  await tick(1);
  await small;
  assert.deepEqual(order, ['small']);
  await tick(799);
  assert.deepEqual(order, ['small']);
  await tick(1);
  await large;
  assert.deepEqual(order, ['small', 'large']);
});

test('a new segment gets a share only from the time it joins', async t => {
  const tick = clock(t);
  const limiter = createLimiter(16);
  const order = [];
  const first = limiter.wait(16_000).then(() => order.push(1));
  await tick(500);
  const second = limiter.wait(16_000).then(() => order.push(2));
  await tick(999);
  assert.deepEqual(order, []);
  await tick(1);
  await first;
  assert.deepEqual(order, [1]);
  await tick(499);
  assert.deepEqual(order, [1]);
  await tick(1);
  await second;
  assert.deepEqual(order, [1, 2]);
});

test('speed changes apply to remaining bytes and unlimited mode releases all waiters', async t => {
  const tick = clock(t);
  const limiter = createLimiter(100);
  let done = false;
  const received = limiter.wait(100_000).then(() => { done = true; });
  await tick(250);
  limiter.setSpeed(500);
  await tick(100);
  limiter.setSpeed(50);
  await tick(499);
  assert.equal(done, false);
  await tick(1);
  await received;
  const signal = new AbortController().signal;
  const waits = [limiter.wait(1_000_000, signal), limiter.wait(40_000, signal)];
  assert.equal(getEventListeners(signal, 'abort').length, 2);
  limiter.setSpeed(0);
  await Promise.all(waits);
  assert.equal(getEventListeners(signal, 'abort').length, 0);
  await limiter.wait(1_000_000);
});

test('aborting a waiting segment promptly frees capacity and removes listeners', async t => {
  const tick = clock(t);
  const limiter = createLimiter(100);
  const controller = new AbortController();
  const waiting = limiter.wait(2_000_000, controller.signal);
  const remaining = limiter.wait(50_000);
  controller.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
  await assert.rejects(limiter.wait(20, controller.signal), { name: 'AbortError' });
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  await tick(500);
  await remaining;
  await limiter.wait(0);
  await assert.rejects(limiter.wait(-1), RangeError);
  assert.throws(() => limiter.setSpeed(15), RangeError);
});

test('idle time cannot accumulate a large burst of transferable bytes', async t => {
  const tick = clock(t);
  const limiter = createLimiter(100);
  await tick(60_000);
  let done = false;
  const waiting = limiter.wait(100_000).then(() => { done = true; });
  await tick(999);
  assert.equal(done, false);
  await tick(1);
  await waiting;
});

test('only transient network and server failures are retried', () => {
  for (const code of ['ECONNRESET', 'ETIMEDOUT', 'ERR_STREAM_PREMATURE_CLOSE', 'EAI_AGAIN', 'ENETUNREACH']) {
    assert.equal(shouldRetry({ code }), true);
  }
  for (const statusCode of [408, 429, 500, 503, 599]) assert.equal(shouldRetry({ statusCode }), true);
  for (const statusCode of [206, 302, 400, 401, 403, 404, 416, 600]) {
    assert.equal(shouldRetry({ statusCode, code: 'ECONNRESET' }), false);
  }
  for (const code of ['ENOSPC', 'EACCES', 'ABORT_ERR', 'ERR_INVALID_URL', 'CERT_HAS_EXPIRED']) {
    assert.equal(shouldRetry({ code }), false);
  }
  assert.equal(shouldRetry({ name: 'AbortError', code: 'ECONNRESET' }), false);
  assert.equal(shouldRetry({ name: 'TimeoutError' }), true);
  assert.equal(shouldRetry(null), false);
});

test('retry delays back off exponentially and honor bounded Retry-After headers', t => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(attempt => retryDelay({}, attempt)),
    [1000, 2000, 4000, 8000, 16000, 16000]);
  for (const invalid of ['NaN', '-1', '1.5', 'now', '', undefined]) {
    assert.equal(retryDelay({ retryAfter: invalid }, 2), 2000);
  }
  assert.equal(retryDelay({ retryAfter: '0' }, 3), 0);
  assert.equal(retryDelay({ retryAfter: ' 15 ' }, 3), 15000);
  assert.equal(retryDelay({ retryAfter: 999 }, 3), 60000);
  const now = Date.UTC(2025, 0, 1);
  t.mock.method(Date, 'now', () => now);
  assert.equal(retryDelay({ retryAfter: new Date(now + 8000).toUTCString() }), 8000);
  assert.equal(retryDelay({ retryAfter: new Date(now - 8000).toUTCString() }), 0);
  assert.equal(retryDelay({ retryAfter: new Date(now + 80000).toUTCString() }), 60000);
});
