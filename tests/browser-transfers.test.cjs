'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const dns = require('node:dns');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { createManager } = require('../desktop/downloads.cjs');

const archive = Buffer.from('PK sample archive');
const offer = {
  url: 'https://files.example.test/get?token=private#discard',
  filename: 'Camp.zip', total: archive.length, mime: 'application/zip'
};
const zip = { 'Content-Type': 'application/zip', 'Content-Length': archive.length };

async function fixture(t, handler) {
  const directory = await fs.mkdtemp(path.join(__dirname, 'handoff-'));
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(req);
    handler(req, res, seen.length);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let events = 0;
  const manager = createManager({
    getDirectory: () => directory,
    onChange: () => events++,
    // Route just the test origin to the fixture. Production uses the HTTP
    // client's direct socket lookup, exercised separately below.
    browserRequest(url, options, callback) {
      assert.equal(url.hostname, 'files.example.test');
      assert.equal(options.agent, false);
      assert.equal(typeof options.lookup, 'function');
      return http.get('http://127.0.0.1:' + server.address().port + url.pathname + url.search, options, callback);
    }
  });
  t.after(async () => {
    await manager.shutdown();
    server.closeAllConnections();
    server.close();
    await fs.rm(directory, { recursive: true, force: true });
  });
  return { manager, directory, seen, events: () => events };
}

async function waitFor(manager, status) {
  for (let i = 0; i < 200; i++) {
    const items = manager.list();
    if (items.length && items.every(i => i.status === status)) return items;
    await sleep(15);
  }
  assert.fail('Expected ' + status + ', got ' + manager.list().map(i => i.status + ' ' + i.error));
}

test('hold one GET after writing bytes, then pause and resume the very same transfer', async t => {
  const { manager, directory, seen, events } = await fixture(t, (_, res) => {
    res.writeHead(200, zip);
    res.write(archive.subarray(0, 4));
    setTimeout(() => res.end(archive.subarray(4)), 75);
  });
  const controller = new AbortController();
  const reservation = await manager.prepareBrowser(offer, { signal: controller.signal });
  const [part] = await fs.readdir(directory);
  assert.match(part, /^\.campfire-.*\.part$/);
  assert.ok((await fs.stat(path.join(directory, part))).size >= 4);
  assert.equal(events(), 0);
  assert.deepEqual(manager.list(), []);
  const id = reservation.commit();
  assert.throws(() => reservation.commit());
  manager.pause(id);
  controller.abort();
  await reservation.abort();
  await sleep(100);
  assert.equal(manager.list()[0].status, 'paused');
  manager.resume(id);
  const [item] = await waitFor(manager, 'completed');
  assert.equal(item.id, id);
  assert.equal(item.name, 'Camp.zip');
  assert.equal(item.url, '');
  assert.equal(item.browser, true);
  assert.deepEqual(await fs.readFile(item.path), archive);
  assert.deepEqual(await fs.readdir(directory), ['Camp.zip']);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, '/get?token=private');
  assert.equal(seen[0].method, 'GET');
  for (const field of ['authorization', 'cookie', 'referer']) assert.equal(seen[0].headers[field], undefined);
});

test('abort before and after readiness, and shutdown, discard the reservation without history', async t => {
  const entered = Promise.withResolvers();
  const { manager, directory, events } = await fixture(t, (_, res, count) => {
    if (count === 1) return entered.resolve();
    res.writeHead(200, zip).end(archive);
  });
  const controller = new AbortController();
  const pending = manager.prepareBrowser(offer, { signal: controller.signal });
  await entered.promise;
  controller.abort();
  await assert.rejects(pending);
  const abandoned = await manager.prepareBrowser(offer);
  await abandoned.abort();
  assert.throws(() => abandoned.commit());
  const delayed = await manager.prepareBrowser(offer);
  await manager.shutdown();
  assert.throws(() => delayed.commit());
  assert.deepEqual(manager.list(), []);
  assert.deepEqual(await fs.readdir(directory), []);
  assert.equal(events(), 0);
});

test('known and unknown sizes, browser name and server name, duplicates and verified empty responses', async t => {
  const { manager, directory } = await fixture(t, (_, res, count) => {
    if (count === 3) return res.writeHead(200, { 'Content-Length': 0, 'Content-Disposition': 'attachment; filename=Empty.pdf' }).end();
    res.writeHead(200, { 'Content-Disposition': 'attachment; filename=Sample.zip' });
    res.write(archive);
    res.end();
  });
  for (const filename of ['../Sample.zip', '', '']) {
    const item = await manager.prepareBrowser({ url: offer.url, filename, total: -1, mime: '' });
    item.commit();
  }
  await waitFor(manager, 'completed');
  assert.deepEqual((await fs.readdir(directory)).sort(), ['Empty.pdf', 'Sample (1).zip', 'Sample.zip']);
  assert.equal((await fs.stat(path.join(directory, 'Empty.pdf'))).size, 0);
});

test('decline protected, redirected, unsafe, compressed, ambiguous and mismatched responses', async t => {
  const responses = [
    [401, {}], [403, {}], [302, { Location: '/secret' }], [206, zip],
    [200, { 'Content-Type': 'text/html' }, '<form>Sign in</form>'],
    [200, { 'Content-Type': 'application/zip' }, '<!doctype html>  '],
    [200, { ...zip, 'Content-Encoding': 'gzip' }],
    [200, { ...zip, 'Content-Disposition': 'attachment; filename=report.pdf' }],
    [200, { ...zip, 'Content-Disposition': 'attachment; filename=app.exe' }],
    [200, { ...zip, 'Content-Type': 'text/plain' }],
    [200, { ...zip, 'Content-Length': 1 }, 'a'],
    [200, { ...zip, 'Content-Range': 'bytes 0-9/10' }],
    [200, { ...zip, 'WWW-Authenticate': 'Basic' }],
    [200, {}, 'unknown']
  ];
  const { manager, directory, seen, events } = await fixture(t, (_, res, count) => {
    const [code, headers, content = archive] = responses[count - 1];
    res.writeHead(code, headers).end(content);
  });
  for (let i = 0; i < responses.length; i++) {
    const input = i === responses.length - 1 ? { url: offer.url }
      : i === 5 ? { ...offer, total: 0 } : offer;
    await assert.rejects(manager.prepareBrowser(input));
  }
  assert.equal(seen.length, responses.length);
  assert.equal(events(), 0);
  assert.deepEqual(manager.list(), []);
  assert.deepEqual(await fs.readdir(directory), []);
});

test('private endpoints, credentialed URLs and active content never reach the network', async t => {
  const { manager, seen } = await fixture(t, (_, res) => res.end());
  for (const url of [
    'http://localhost/file', 'http://127.1/file', 'http://0x7f000001/',
    'http://[::ffff:127.0.0.1]/', 'http://169.254.169.254/', 'http://[fd00::1]/',
    'https://app.internal/', 'http://[fe80::1234]/', 'http://192.168.0.99/',
    'https://private@files.example.test/', 'http://example.org:8080/', 'file:///x.zip',
    'https://files.example.test/test.%65xe'
  ]) await assert.rejects(manager.prepareBrowser({ ...offer, url }));
  for (const filename of ['active.cmd', 'file.url', 'tool.lnk', 'download.msi', 'script.JS', 'active.htm']) {
    await assert.rejects(manager.prepareBrowser({ ...offer, filename }));
  }
  assert.equal(seen.length, 0);
});

test('the real HTTP socket lookup rejects a hostname resolving to mixed public and private addresses', async t => {
  const directory = await fs.mkdtemp(path.join(__dirname, 'lookup-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const manager = createManager({ getDirectory: () => directory });
  let calls = 0;
  t.mock.method(dns, 'lookup', (host, options, done) => {
    calls++;
    assert.equal(host, 'files.example.test');
    assert.equal(options.all, true);
    done(null, [{ address: '1.1.1.1', family: 4 }, { address: '10.0.0.1', family: 4 }]);
  });
  await assert.rejects(manager.prepareBrowser(offer), /Continue this download/);
  assert.equal(calls, 1);
  assert.deepEqual(await fs.readdir(directory), []);
});

test('canceled handoffs retain browser validation when retried and never retry in a new session', async t => {
  const { manager, seen, directory } = await fixture(t, (_, res, count) => {
    if (count === 2) return res.writeHead(302, { Location: '/login' }).end();
    res.writeHead(200, zip).end(archive);
  });
  const handoff = await manager.prepareBrowser(offer);
  const id = handoff.commit();
  manager.cancel(id);
  const second = createManager({ initialItems: manager.list(), getDirectory: () => directory });
  assert.deepEqual(second.list(), []);
  assert.equal(manager.retry(id), id);
  const [failure] = await waitFor(manager, 'error');
  assert.match(failure.error, /browser/);
  assert.equal(manager.retry(id), id);
  await waitFor(manager, 'completed');
  assert.equal(seen.length, 3);
});

test('offer with an unusable destination never opens a request', async t => {
  const manager = createManager({
    getDirectory: () => path.join(__dirname, 'missing-folder', 'Downloads'),
    browserRequest() { assert.fail('Should never issue the request'); }
  });
  await assert.rejects(manager.prepareBrowser(offer), { code: 'ENOENT' });
  assert.deepEqual(manager.list(), []);
});

test('a split login page disguised as an archive is left with the browser', async t => {
  const { manager, directory } = await fixture(t, (_, res) => {
    res.writeHead(200, { 'Content-Type': 'application/zip' });
    res.write('  <');
    setTimeout(() => res.end('html><form>Log in</form></html>'), 30);
  });
  await assert.rejects(manager.prepareBrowser({ ...offer, total: -1 }), /browser/);
  assert.deepEqual(manager.list(), []);
  assert.deepEqual(await fs.readdir(directory), []);
});

test('a broken socket before commit cannot claim an incomplete transfer', async t => {
  let breakConnection;
  const { manager, directory } = await fixture(t, (_, res) => {
    res.writeHead(200, zip);
    res.write(archive.subarray(0, 4));
    breakConnection = () => res.destroy();
  });
  const held = await manager.prepareBrowser(offer);
  breakConnection();
  await sleep(100);
  assert.throws(() => held.commit(), /browser/);
  await held.abort();
  assert.deepEqual(manager.list(), []);
  assert.deepEqual(await fs.readdir(directory), []);
});
