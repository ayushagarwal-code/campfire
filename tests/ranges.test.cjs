'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { downloadRanges } = require('../desktop/ranges.cjs');

const data = Buffer.alloc(4 * 1024 * 1024 + 29);
for (let i = 0; i < data.length; ++i) data[i] = (i * 41 + (i >>> 16)) % 251;

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(__dirname, 'ranges-'));
  const name = path.join(dir, 'sample.part');
  await fs.writeFile(name, '');
  const requests = [];
  const cfg = {
    payload: data,
    headers: { 'Accept-Ranges': 'bytes', ETag: '"one"' }
  };
  const server = http.createServer((req, res) => {
    const { payload, headers } = cfg;
    const match = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range);
    if (!match) {
      res.writeHead(200, { ...headers, 'Content-Length': payload.length });
      res.end(payload);
      return;
    }
    const start = Number(match[1]), end = Number(match[2]);
    requests.push({ start, end, validator: req.headers['if-range'] });
    const responseHeaders = {
      ...headers, 'Content-Length': end + 1 - start,
      'Content-Range': 'bytes ' + start + '-' + end + '/' + payload.length
    };
    if (cfg.onRange?.(res, responseHeaders, start, end)) return;
    res.writeHead(206, responseHeaders).end(payload.subarray(start, end + 1));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = new URL('http://127.0.0.1:' + server.address().port + '/example?key=secret');
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 4 });
  });

  async function run({ saved, connections = 4, prefix, stopAt, wait, sourceURL = url } = {}) {
    const file = await fs.open(name, 'r+');
    const controller = new AbortController();
    const { signal } = controller;
    function get(headers, signal) {
      return new Promise((resolve, reject) => {
        http.get(url, { headers, signal }, resolve).on('error', reject);
      });
    }
    const states = [];
    let latest, budget = 0;
    try {
      const source = { url: sourceURL, response: await get({}, signal) };
      if (prefix) {
        source.iterator = source.response[Symbol.asyncIterator]();
        source.prefix = (await source.iterator.next()).value;
        await file.write(source.prefix);
      }
      await downloadRanges({
        source, saved, file, signal, connections,
        wait: async (n, signal) => {
          signal.throwIfAborted();
          if (wait) await wait(n, signal);
          budget += n;
        },
        request(start, end, validator, s) {
          return get({ Range: 'bytes=' + start + '-' + end, 'If-Range': validator }, s);
        },
        progress(received, total, active, resumable) {
          states.push({ received, total, active, resumable });
        },
        checkpoint(meta) {
          latest = meta;
          if (stopAt && states.at(-1)?.received >= stopAt) controller.abort();
        }
      });
    } catch (error) {
      if (!stopAt || !signal.aborted) {
        error.snapshot = latest;
        throw error;
      }
    } finally {
      await file.close();
    }
    return { saved: latest, states, budget };
  }
  return { run, cfg, requests, name, read: () => fs.readFile(name) };
}

test('parallel workers cover each byte once, including the original browser prefix', async t => {
  const { run, requests, read } = await fixture(t);
  const { states, saved, budget } = await run({ prefix: true });
  assert.equal(requests.length, 3);
  assert.equal(states[0].active, 4);
  assert.deepEqual(states.at(-1), { received: data.length, total: data.length, active: 0, resumable: true });
  assert.ok(states.every((p,i) => !i || p.received >= states[i-1].received));
  assert.equal(budget, data.length);
  assert.deepEqual(requests.map(r => [r.start, r.end, r.validator]).sort(),
    saved.parts.slice(1).map(p => [p.start, p.end - 1, '"one"']).sort());
  assert.ok((await read()).equals(data));
  assert.doesNotMatch(JSON.stringify(saved), /secret|example/);
});

test('reopening a sparse multipart file requests only missing bytes, even after lowering concurrency', async t => {
  const { run, requests, read } = await fixture(t);
  const interrupted = await run({ stopAt: 384 * 1024 });
  const saved = JSON.parse(JSON.stringify(interrupted.saved));
  const received = saved.parts.reduce((n,p) => n + p.next - p.start, 0);
  assert.ok(received > 0 && received < data.length);
  requests.length = 0;
  const resumed = await run({ saved, connections: 1 });
  assert.equal(resumed.states[0].received, received);
  assert.equal(resumed.budget + received, data.length);
  assert.ok(resumed.states.every(p => p.active <= 1));
  assert.deepEqual(requests.map(r => [r.start, r.end]),
    saved.parts.filter(p => p.next < p.end).map(p => [p.next, p.end - 1]));
  assert.ok((await read()).equals(data));
});

test('small single-stream files use strong validators to resume from an exact offset', async t => {
  const { run, requests, cfg, read } = await fixture(t);
  cfg.payload = data.subarray(0,512 * 1024);
  const { saved } = await run({ stopAt: 1024 });
  assert.equal(saved.parts.length, 1);
  assert.equal(requests.length, 0);
  await run({ saved });
  assert.deepEqual(requests, [{ start:saved.parts[0].next, end:cfg.payload.length - 1, validator:'"one"' }]);
  assert.ok((await read()).equals(cfg.payload));
});

test('ignored or invalid ranges use one coherent full GET, including after a browser handoff', async t => {
  const { run, requests, cfg, read } = await fixture(t);
  for (const incompatible of [
    (res) => res.writeHead(200).end('different'),
    (res,h) => res.writeHead(206, { ...h, 'Content-Range': 'bytes 0-0/1' }).end('x'),
    (res,h) => res.writeHead(206, { ...h, ETag:'"changed"' }).end('x'),
    (res,h) => res.writeHead(206, { ...h, 'Content-Encoding':'gzip' }).end('x'),
    (res,h) => res.writeHead(206, { ...h, 'Content-Length':1 }).end('x'),
    (res) => res.writeHead(416).end()
  ]) {
    cfg.onRange = incompatible;
    requests.length = 0;
    const result = await run({ prefix:true });
    assert.ok(requests.length > 0 && requests.length <= 3);
    assert.equal(result.saved, null);
    assert.equal(result.states.at(-1).resumable, false);
    assert.equal(result.budget, data.length);
    assert.ok((await read()).equals(data));
  }
});

test('changed identity or bad on-disk data invalidates a checkpoint before any offsets are reused', async t => {
  const { run, name, requests, cfg, read } = await fixture(t);
  cfg.payload = data.subarray(0,512 * 1024);
  for (const problem of ['digest','bad offset','truncated','validator','resource']) {
    const { saved } = await run({ stopAt: 1024 });
    if (problem === 'digest') {
      const handle = await fs.open(name, 'r+');
      try { await handle.write(Buffer.from([0xff]),0,1,0); } finally { await handle.close(); }
    }
    if (problem === 'bad offset') saved.parts[0].next = Number.MAX_SAFE_INTEGER;
    if (problem === 'truncated') await fs.truncate(name, 0);
    if (problem === 'validator') {
      cfg.headers.ETag = '"two"';
      cfg.payload = Buffer.alloc(cfg.payload.length, 7);
    }
    const sourceURL = problem === 'resource' ? 'https://example.org/new' : undefined;
    const result = await run({ saved, sourceURL });
    assert.equal(result.budget, cfg.payload.length);
    assert.equal(requests.length, 0);
    assert.ok((await read()).equals(cfg.payload));
  }
});

test('weak or absent validators force a single stream, while stable HTTP dates permit ranges', async t => {
  const { run, requests, cfg, read } = await fixture(t);
  const modified = 'Wed, 21 Oct 2015 07:28:00 GMT';
  for (const headers of [
    { 'Accept-Ranges':'bytes' },
    { 'Accept-Ranges':'bytes', ETag:'W/"one"' },
    { 'Accept-Ranges':'none', ETag:'"one"' },
    { 'Accept-Ranges':'bytes', 'Last-Modified':modified, Date:modified }
  ]) {
    cfg.headers = headers;
    assert.equal((await run()).saved, null);
    assert.equal(requests.length, 0);
  }
  cfg.headers = { 'Accept-Ranges':'bytes', 'Last-Modified':modified };
  const { saved } = await run({ connections:2 });
  assert.equal(saved.validator, modified);
  assert.equal(requests[0].validator, modified);
  assert.ok((await read()).equals(data));
});

test('a dropped range keeps a usable snapshot and a subsequent attempt repairs the transfer', async t => {
  const { run, cfg, read } = await fixture(t);
  cfg.onRange = (res,h,start) => {
    res.writeHead(206,h);
    res.write(cfg.payload.subarray(start,start+4096));
    setTimeout(() => res.destroy(), 25);
    return true;
  };
  let saved;
  await assert.rejects(run({ connections:2 }), error => {
    saved = error.snapshot;
    return ['ECONNRESET','ERR_STREAM_PREMATURE_CLOSE'].includes(error.code);
  });
  assert.ok(saved.parts.some(p=>p.next > p.start));
  delete cfg.onRange;
  await run({ saved });
  assert.ok((await read()).equals(data));
});
