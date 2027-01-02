'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { createManager } = require('../desktop/downloads.cjs');
const { loadHistory, saveHistory } = require('../desktop/history.cjs');

const day = 86_400_000;

async function until(ready) {
  const deadline = performance.now() + 7000;
  while (!ready()) {
    if (performance.now() >= deadline) assert.fail('Timed out waiting for ' + ready.toString());
    await sleep(10);
  }
}

async function fixture(t, handle = (req, res) => res.end(req.url)) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'campfire-schedule-'));
  const history = path.join(folder, 'campfire.json');
  const requests = [];
  const managers = [];
  const server = http.createServer((req, res) => {
    requests.push(req.url);
    handle(req, res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  t.after(async () => {
    for (const instance of managers) await instance.shutdown();
    server.closeAllConnections();
    server.close();
    await fs.rm(folder, { recursive: true, force: true, maxRetries: 5 });
  });
  function manager(options) {
    const instance = createManager({ getDirectory: () => folder, limits: { concurrent: 1 }, ...options });
    managers.push(instance);
    return instance;
  }
  async function quit(instance) {
    await instance.shutdown({ preserve: true });
    await saveHistory(history, { folder, items: instance.list(), marshmallows: 0 });
    return (await loadHistory(history, folder)).items;
  }
  return { manager, base, requests, folder, quit };
}

test('validates an entire batch before opening links and bounds raw and normalized input', async t => {
  const { manager, base, requests, folder } = await fixture(t);
  const m = manager();
  const good = base + 'good';
  for (const links of [
    undefined, [], [null], [good, 'ftp://wrong'], [good, 'http://user@example.org'],
    [good, 'https://a.example/\nhttps://b.example/'], [good, ' '], [good, 42],
    [good, 'https:example.org'], [good, base + 'file ' + good], [good, base + '\\folder'],
    [good, base + 'x'.repeat(16_384)], [good, base + '😀'.repeat(1500)],
    Array(101).fill(good), Array(40).fill(base + 'x'.repeat(14_000)),
    Array(50).fill(base + 'ø'.repeat(1800))
  ]) {
    assert.throws(() => m.inspect(links));
    assert.throws(() => m.addBatch({ links }));
  }
  for (const startAt of [null, -1, NaN, Date.now() - 1, 'later', Date.now() + day * 366]) {
    assert.throws(() => m.addBatch({ links: [good], startAt }));
  }
  assert.throws(() => m.addBatch({ links: [good], allowDuplicates: 1 }));
  assert.deepEqual(m.list(), []);
  assert.deepEqual(requests, []);
  assert.deepEqual(await fs.readdir(folder), []);
});

test('batch inspection counts active canonical matches only and never returns existing links', async t => {
  const { manager } = await fixture(t);
  let updates = 0;
  const m = manager({ onChange: () => { updates++; } });
  const a = 'https://example.org/a.zip?token=abc';
  const variant = 'HTTPS://EXAMPLE.ORG:443/b/../a.zip?token=abc#part';
  const b = 'https://example.org/a.zip?token=def';
  const startAt = Date.now() + day * 90;
  assert.deepEqual(m.addBatch({ links: [a, variant, b], startAt }), { added: 2, skipped: 1 });
  assert.equal(updates, 1);
  assert.deepEqual(m.inspect([variant, a, b, 'http://example.org/a.zip']), { duplicates: 2 });
  assert.deepEqual(m.addBatch({ links: [variant, a], startAt }), { added: 0, skipped: 2 });
  assert.deepEqual(m.addBatch({ links: [variant, a], startAt, allowDuplicates: true }), { added: 1, skipped: 1 });
  assert.equal(updates, 2);
  for (const item of m.list()) m.cancel(item.id);
  assert.deepEqual(m.inspect([a, b]), { duplicates: 0 });
  assert.deepEqual(m.addBatch({
    links: Array.from({ length: 100 }, (_, i) => a + i), startAt
  }), { added: 100, skipped: 0 });
  assert.equal(updates, 6);
});

test('scheduled links do not open until due, and start now, editing, and cancellation act exactly once', async t => {
  const { manager, base, folder, requests } = await fixture(t);
  let saved = false;
  const m = manager({ onChange: (_, dirty) => { saved = dirty; } });
  const startAt = Date.now() + day * 180;
  m.addBatch({ links: ['one', 'two', 'three'].map(v => base + v), startAt });
  const [third, second, first] = m.list();
  m.startPending();
  m.pauseAll();
  m.pause(first.id);
  m.resumeAll();
  assert.ok(m.list().every(item => item.status === 'scheduled' && item.startAt === startAt));
  assert.deepEqual(await fs.readdir(folder), []);
  m.cancel(third.id);
  m.startNow(third.id);
  assert.throws(() => m.reschedule({ id: second.id, startAt: -1 }));
  assert.equal(m.list()[1].startAt, startAt);
  m.reschedule({ id: second.id, startAt: Date.now() + 300 });
  assert.equal(saved, true);
  m.startNow(first.id);
  m.startNow(first.id);
  assert.throws(() => m.reschedule({ id: first.id, startAt }));
  await until(() => m.list().filter(item => item.status === 'completed').length === 2);
  assert.deepEqual(requests, ['/one', '/two']);
  assert.equal(m.list()[0].status, 'canceled');
  assert.ok(m.list().every(item => item.startAt === undefined));
  assert.deepEqual(m.inspect([base + 'one', base + 'two']), { duplicates: 0 });
});

test('future schedules survive shutdown, overdue batches start in time order after resume or restart', async t => {
  const { manager, base, quit, requests } = await fixture(t);
  const first = manager();
  const now = Date.now();
  first.addBatch({ links: [base + 'last'], startAt: now + 4 * day });
  first.addBatch({ links: [base + 'a', base + 'b'], startAt: now + day });
  first.addBatch({ links: [base + 'c'], startAt: now + 2 * day });
  const initialItems = await quit(first);
  assert.ok(initialItems.every(item => item.resumeOnOpen && item.status === 'scheduled'));
  t.mock.method(Date, 'now', () => now + 3 * day);
  let installing = true;
  const second = manager({ initialItems, canStartScheduled: () => !installing });
  second.startPending();
  second.checkSchedule();
  assert.ok(second.list().every(item => item.status === 'scheduled'));
  installing = false;
  second.checkSchedule();
  second.startPending();
  second.checkSchedule();
  await until(() => second.list().filter(item => item.status === 'completed').length === 3);
  assert.deepEqual(requests, ['/a', '/b', '/c']);
  const third = manager({ initialItems: await quit(second) });
  Date.now.mock.mockImplementation(() => now + 5 * day);
  third.startPending();
  await until(() => third.list().every(item => item.status === 'completed'));
  assert.deepEqual(requests, ['/a', '/b', '/c', '/last']);
});

test('damaged schedules remain stopped when history loads', async t => {
  const { manager, base, folder, requests } = await fixture(t);
  const initialItems = [undefined, null, -1, 0, 'later', Date.now() + day * 400].map((startAt, i) => ({
    id: String(i), url: base + i, name: String(i), directory: folder, startAt,
    status: 'scheduled', resumeOnOpen: true
  }));
  const m = manager({ initialItems });
  m.startPending();
  assert.ok(m.list().every(item => item.status === 'error'));
  assert.deepEqual(requests, []);
});

test('pausing a batch is atomic and resume preserves custom queue priority across restart', async t => {
  const { manager, base, quit, requests } = await fixture(t);
  const links = ['first', 'middle', 'last'].map(v => base + v);
  const changes = [];
  const first = manager({ onChange: (items, dirty) => changes.push({ items, dirty }) });
  first.addBatch({ links });
  const [last, middle, running] = first.list();
  assert.equal(changes.length, 1);
  assert.equal(last.queuePosition, 2);
  first.prioritize(last.id);
  assert.equal(changes.at(-1).dirty, true);
  first.prioritize(last.id);
  first.prioritize(running.id);
  first.prioritize('unknown');
  assert.equal(changes.length, 2);
  first.pauseAll();
  first.pauseAll();
  assert.equal(changes.length, 3);
  assert.ok(first.list().every(item => item.status === 'paused'));
  assert.equal(first.inspect(links).duplicates, 3);
  assert.equal(first.list().find(item => item.id === middle.id).pauseOrder, 3);
  const second = manager({ initialItems: await quit(first) });
  second.startPending();
  assert.deepEqual(requests, []);
  second.resumeAll();
  second.resumeAll();
  assert.deepEqual(second.list().map(item => item.queuePosition), [1, 2, undefined]);
  assert.equal(second.inspect(links).duplicates, 3);
  await until(() => second.list().every(item => item.status === 'completed'));
  assert.deepEqual(requests, ['/first', '/last', '/middle']);
});

test('pause all also stops retry timers, and resume all starts each transfer once', async t => {
  let attempts = 0;
  const { manager, base, requests } = await fixture(t, (req, res) => {
    if (++attempts === 1) res.writeHead(503, { 'Retry-After': '60' }).end();
    else res.end('ok');
  });
  const m = manager();
  const links = [base + 'retry'];
  m.addBatch({ links });
  await until(() => m.list()[0].status === 'retrying');
  assert.equal(m.inspect(links).duplicates, 1);
  m.pauseAll();
  assert.equal(m.list()[0].status, 'paused');
  assert.equal(m.list()[0].retryAt, undefined);
  m.resumeAll();
  await until(() => m.list()[0].status === 'completed');
  assert.deepEqual(requests, ['/retry', '/retry']);
});
