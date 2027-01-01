'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { createManager } = require('../desktop/downloads.cjs');

const sample = Buffer.from('Portable campfire ☕\n'.repeat(512));

async function setup(t, handler, options = {}) {
  const root = await fs.mkdtemp(path.join(__dirname, 'transfer-'));
  const directory = path.join(root, 'Tiny Camp 🪵');
  await fs.mkdir(directory);
  const manager = createManager({ getDirectory: () => directory, ...options });
  const server = http.createServer(handler);
  t.after(async () => {
    await manager.shutdown();
    server.closeAllConnections();
    server.close();
    await fs.rm(root, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  return { directory, manager, base };
}

async function until(manager, condition) {
  const start = Date.now();
  while (Date.now() - start < 5000) {
    const items = manager.list();
    if (condition(items)) return items;
    await sleep(15);
  }
  assert.fail('Timed out waiting for transfers. ' + JSON.stringify(manager.list()));
}

async function finished(manager) {
  return until(manager, items => items.every(item => ['completed', 'error'].includes(item.status)));
}

function slowStream(req, res) {
  res.writeHead(200, { 'Content-Length': sample.length });
  let offset = 0;
  const timer = setInterval(() => {
    res.write(sample.subarray(offset, offset + 256));
    offset += 256;
    if (offset >= sample.length) {
      clearInterval(timer);
      res.end();
    }
  }, 20);
  res.on('close', () => clearInterval(timer));
}

test('invalid inputs fail before opening any request or file', () => {
  const manager = createManager({ getDirectory: () => __dirname });
  for (const link of [null, 0, '', '   ', 'https://', 'file:///C:/secret', 'ftp://example.org',
    'data:text/html,hello', 'https://user:password@example.org', 'https://example.org/' + 'a'.repeat(16384)]) {
    assert.throws(() => manager.add(link), /HTTP/);
  }
  assert.deepEqual(manager.list(), []);
  const missingDir = createManager({ getDirectory: () => '' });
  assert.throws(() => missingDir.add('https://example.org/'), /folder/);
});

test('follows relative redirects, decodes UTF-8 filenames and keeps concurrent files distinct', async t => {
  const { manager, directory, base } = await setup(t, (req, res) => {
    if (req.url === '/start') return res.writeHead(302, { Location: './get?key=123' }).end();
    res.setHeader('Content-Disposition', "attachment; filename=fallback; filename*=UTF-8''..%2F..%2Fm%C3%A9t%C3%A9o%20%F0%9F%94%A5.txt");
    res.end(sample);
  });
  const existing = path.join(directory, 'météo 🔥.txt');
  await fs.writeFile(existing, 'original');
  const id1 = manager.add(base + '/start');
  const id2 = manager.add(base + '/start');
  const items = await finished(manager);
  assert.deepEqual(items.map(item => item.id), [id2, id1]);
  assert.deepEqual(items.map(item => item.name).sort(), ['météo 🔥 (1).txt', 'météo 🔥 (2).txt']);
  for (const item of items) {
    assert.equal(item.status, 'completed');
    assert.equal(item.received, item.total);
    assert.equal(item.total, sample.length);
    assert.equal(path.dirname(item.path), directory);
    assert.deepEqual(await fs.readFile(item.path), sample);
  }
  assert.equal(await fs.readFile(existing, 'utf8'), 'original');
  manager.remove(id1);
  manager.clearCompleted();
  assert.deepEqual(manager.list(), []);
  assert.equal((await fs.readdir(directory)).length, 3);
});

test('handles zero and unknown lengths, reserved Windows names and invalid punctuation', async t => {
  const { manager, base } = await setup(t, (req, res) => {
    if (req.url === '/empty') return res.end();
    res.setHeader('Content-Disposition', 'attachment; filename="C:\\folder\\Lpt1.t?x:t.. "');
    res.write(sample);
    res.end();
  });
  manager.add(base + '/empty');
  manager.add(base + '/chunked');
  const [stream, empty] = await finished(manager);
  assert.equal(empty.status, 'completed');
  assert.equal(empty.total, 0);
  assert.equal(stream.name, '_Lpt1.t_x_t');
  assert.equal(stream.total, sample.length);
  assert.deepEqual(await fs.readFile(stream.path), sample);
});

test('pause holds the file open and resume completes the same response', async t => {
  let requests = 0;
  const { manager, base } = await setup(t, (req, res) => {
    requests++;
    slowStream(req, res);
  });
  const id = manager.add(base + '/cozy%20night.txt#anchor');
  await until(manager, ([item]) => item.speed > 0);
  manager.pause(id);
  manager.pause(id);
  manager.remove(id);
  assert.equal(manager.list()[0].status, 'paused');
  await sleep(50);
  const bytes = manager.list()[0].received;
  await sleep(150);
  assert.equal(manager.list()[0].received, bytes);
  manager.resume(id);
  const [item] = await finished(manager);
  assert.equal(item.name, 'cozy night.txt');
  assert.deepEqual(await fs.readFile(item.path), sample);
  assert.equal(requests, 1);
});

test('cancel during pause, immediately retry and shut down without orphaned parts', async t => {
  let requests = 0;
  const { manager, directory, base } = await setup(t, (req, res) => {
    if (++requests === 2) return res.end(sample);
    slowStream(req, res);
  });
  const id = manager.add(base + '/a.txt');
  await until(manager, ([item]) => item.received > 0);
  manager.pause(id);
  manager.cancel(id);
  assert.equal(manager.list()[0].status, 'canceled');
  assert.equal(manager.retry(id), id);
  const [item] = await finished(manager);
  assert.equal(item.status, 'completed');
  manager.add(base + '/b.txt');
  await until(manager, ([item]) => item.received > 0);
  await manager.shutdown();
  assert.equal(manager.list()[0].status, 'canceled');
  assert.throws(() => manager.add(base + '/c.txt'), /closing/);
  assert.deepEqual(await fs.readdir(directory), ['a.txt']);
});

test('rejects redirect loops, unsafe schemes, HTTP failures and truncated responses', async t => {
  const { manager, directory, base } = await setup(t, (req, res) => {
    if (req.url === '/loop') return res.writeHead(307, { Location: '/loop' }).end();
    if (req.url === '/unsafe') return res.writeHead(301, { Location: 'file:///secret' }).end();
    if (req.url === '/missing') return res.writeHead(404).end('missing');
    res.writeHead(200, { 'Content-Length': 999, Connection: 'close' }).end('partial');
  }, { limits: { retries: 0 } });
  for (const endpoint of ['/loop', '/unsafe', '/missing', '/cut']) manager.add(base + endpoint);
  const items = await finished(manager);
  assert.ok(items.every(item => item.status === 'error' && !item.path && item.error));
  assert.match(items[1].error, /404/);
  assert.match(items[2].error, /HTTP/);
  assert.match(items[3].error, /redirects/);
  await manager.shutdown();
  assert.deepEqual(await fs.readdir(directory), []);
});

test('shutdown stops a stalled request and an immediate cancel before connecting', async t => {
  let connected;
  const ready = new Promise(resolve => { connected = resolve; });
  const { manager, directory, base } = await setup(t, () => connected());
  const id = manager.add(base + '/cancel');
  manager.cancel(id);
  const pending = manager.add(base + '/stalled');
  await ready;
  manager.pause(pending);
  await manager.shutdown();
  assert.ok(manager.list().every(item => item.status === 'canceled'));
  assert.deepEqual(await fs.readdir(directory), []);
});

test('restoring an interrupted request does not restart it and retry uses the latest folder', async t => {
  let requests = 0;
  const { base, directory } = await setup(t, (req, res) => {
    requests++;
    res.end(sample);
  });
  const stale = { id: 'x', url: base + '/stale.txt', status: 'paused', name: 'stale.txt' };
  const done = { id: 'y', status: 'completed', name: 'old.txt', path: path.join(directory, 'old.txt') };
  let folder = path.join(directory, 'missing');
  const restored = createManager({ getDirectory: () => folder, initialItems: [null, stale, {}, done] });
  t.after(() => restored.shutdown());
  assert.equal(restored.list().length, 2);
  assert.equal(restored.list()[0].status, 'error');
  assert.equal(restored.list()[1].url, '');
  restored.retry('x');
  await finished(restored);
  assert.match(restored.list()[0].error, /folder/);
  assert.equal(requests, 0);
  folder = directory;
  restored.retry('x');
  const [result] = await finished(restored);
  assert.equal(result.status, 'completed');
  assert.equal(requests, 1);
});
