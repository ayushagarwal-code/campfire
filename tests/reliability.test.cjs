'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { createManager } = require('../desktop/downloads.cjs');

async function until(condition) {
  const deadline = Date.now() + 4000;
  while (!condition()) {
    if (Date.now() >= deadline) assert.fail('Timed out waiting for ' + condition);
    await sleep(10);
  }
}

async function fixture(t, handler, options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'campfire-reliability-'));
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  const manager = createManager({
    getDirectory: () => directory,
    limits: { concurrent: 1, retries: 0 },
    ...options
  });
  t.after(async () => {
    await manager.shutdown();
    server.closeAllConnections();
    server.close();
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 5 });
  });
  return { manager, url, directory };
}

const payload = Buffer.from('part one|part two');
const offset = 9;
const headers = { 'Accept-Ranges': 'bytes', ETag: '"v1"', 'Content-Length': payload.length };
const range = 'bytes=' + offset + '-' + (payload.length - 1);

function finishRange(res) {
  res.writeHead(206, {
    ...headers, 'Content-Length': payload.length - offset,
    'Content-Range': 'bytes ' + range.slice(6) + '/' + payload.length
  }).end(payload.subarray(offset));
}

for (const immediate of [false, true]) {
  test(immediate ? 'immediate resume rejoins the queue while the old file handle closes' :
    'pausing a resumable transfer releases the stalled connection and resumes at the saved offset', async t => {
    const requests = [];
    let closed = false;
    const { manager, url } = await fixture(t, (req, res) => {
      requests.push([req.url, req.headers.range, req.headers['if-range']]);
      if (requests.length === 1) {
        res.on('close', () => { closed = true; });
        res.writeHead(200, headers).write(payload.subarray(0, offset));
      } else if (req.headers.range) finishRange(res);
      else res.writeHead(200, headers).end(payload);
    });
    const id = manager.add(url + '/file');
    await until(() => manager.list()[0].received === offset);
    if (immediate) manager.add(url + '/other');
    manager.pause(id);
    if (!immediate) {
      await until(() => closed);
      assert.equal(manager.list()[0].status, 'paused');
      assert.equal(manager.list()[0].received, offset);
    }
    manager.resume(id);
    if (immediate) assert.equal(manager.list().find(i => i.id === id).queuePosition, 1);
    await until(() => manager.list().every(i => i.status === 'completed'));
    const item = manager.list().find(i => i.id === id);
    assert.deepEqual(await fs.readFile(item.path), payload);
    assert.equal(item.retryCount, 0);
    assert.deepEqual(requests.filter(([name]) => name === '/file'), [
      ['/file', undefined, undefined], ['/file', undefined, undefined], ['/file', range, '"v1"']
    ]);
  });
}

test('pausing a multipart download closes every worker, and cancel removes the checkpoint', async t => {
  const total = 4 * 1024 * 1024;
  let closed = 0;
  const { manager, url, directory } = await fixture(t, (req, res) => {
    const range = req.headers.range;
    const metadata = { ...headers, 'Content-Length': total };
    if (range) {
      metadata['Content-Length'] = total / 4;
      metadata['Content-Range'] = 'bytes ' + range.slice(6) + '/' + total;
    }
    res.on('close', () => { closed++; });
    res.writeHead(range ? 206 : 200, metadata).write(payload);
  }, { limits: { connections: 4, retries: 0 } });
  const id = manager.add(url + '/multi');
  await until(() => manager.list()[0].received === 4 * payload.length);
  manager.pause(id);
  await until(() => closed === 4 && manager.list()[0].connections === 0);
  manager.cancel(id);
  await manager.shutdown();
  const [item] = manager.list();
  assert.equal(item.status, 'canceled');
  assert.equal(item.received, 0);
  assert.equal(item.partial, undefined);
  assert.deepEqual(await fs.readdir(directory), []);
});

test('a throttled range preserves verified progress and respects Retry-After before manual resume', async t => {
  let started = false;
  const ranges = [];
  const { manager, url } = await fixture(t, (req, res) => {
    if (!started) {
      started = true;
      res.writeHead(200, headers).write(payload.subarray(0, offset));
      return;
    }
    if (!req.headers.range) return res.writeHead(200, headers).end(payload);
    ranges.push(req.headers.range);
    if (ranges.length === 1) return res.writeHead(429, { 'Retry-After': '40' }).end();
    finishRange(res);
  }, { limits: { retries: 1 } });
  const id = manager.add(url + '/file');
  await until(() => manager.list()[0].received === offset);
  manager.pause(id);
  manager.resume(id);
  await until(() => manager.list()[0].status === 'retrying');
  const [item] = manager.list();
  assert.ok(item.retryAt - Date.now() > 30_000);
  assert.equal(item.partial.saved.parts[0].next, offset);
  manager.pause(id);
  manager.resume(id);
  await until(() => manager.list()[0].status === 'completed');
  assert.deepEqual(ranges, [range, range]);
  assert.deepEqual(await fs.readFile(manager.list()[0].path), payload);
});

test('a manual link cannot publish a partial or encoded response as the complete original file', async t => {
  const { manager, url, directory } = await fixture(t, (req, res) => {
    if (req.url === '/index.html') {
      return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<html>camp</html>');
    }
    res.writeHead(200, req.url === '/partial' ? { 'Content-Range': 'bytes 3-5/6' } :
      { 'Content-Encoding': 'gzip' }).end('abc');
  });
  manager.add(url + '/partial');
  manager.add(url + '/encoded');
  await until(() => manager.list().every(i => ['error', 'completed'].includes(i.status)));
  assert.ok(manager.list().every(i => i.status === 'error' && i.error && !i.path));
  assert.deepEqual(await fs.readdir(directory), []);
  manager.add(url + '/index.html');
  await until(() => manager.list()[0].status === 'completed');
  assert.equal(await fs.readFile(manager.list()[0].path, 'utf8'), '<html>camp</html>');
});

test('publication refuses a temporary file that grew after the final write', async t => {
  const { manager, url } = await fixture(t, (_, res) => res.end(payload), {
    async destinationFor(item) {
      const part = path.join(item.directory, '.campfire-' + item.partial.key + '.part');
      await fs.appendFile(part, 'unexpected');
      return item.directory;
    }
  });
  manager.add(url + '/file');
  await until(() => ['error', 'completed'].includes(manager.list()[0].status));
  const [item] = manager.list();
  assert.equal(item.status, 'error');
  assert.equal(item.path, '');
});
