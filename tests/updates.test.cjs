'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const path = require('node:path');
const { createUpdater } = require('../desktop/updates.cjs');

const latest = 'https://api.github.com/repos/ayushagarwal-code/campfire/releases/latest';
const base = 'https://github.com/ayushagarwal-code/campfire/releases/download/v1.10.0/';
const cdn = 'https://release-assets.githubusercontent.com/github-production-release-asset/123/test';
const name = 'Campfire-Setup-x64.exe';
const sigName = name + '.sig';
const binary = Buffer.from('Fake installer bytes for a local fixture only.');
const keys = crypto.generateKeyPairSync('ed25519');
const publicKey = keys.publicKey.export({ type: 'spki', format: 'pem' });
const signature = crypto.sign(null, Buffer.concat([
  Buffer.from('Campfire v1.10.0\n'), binary
]), keys.privateKey).toString('base64') + '\n';

function release() {
  return {
    tag_name: 'v1.10.0', draft: false, prerelease: false,
    assets: [
      { name, size: binary.length, state: 'uploaded', browser_download_url: 'https://invalid.example/' },
      { name: sigName, size: signature.length, state: 'uploaded' }
    ]
  };
}

async function fixture(t, overrides = {}) {
  const directory = await fs.mkdtemp(path.join(__dirname, 'updates-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const calls = [], changes = [];
  const routes = {
    [latest]: () => Response.json(release()),
    [base + sigName]: () => new Response(signature),
    [base + name]: () => Response.redirect(cdn, 302),
    [cdn]: () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(binary.subarray(0, 10));
        controller.enqueue(binary.subarray(10));
        controller.close();
      }
    }))
  };
  const updater = createUpdater({
    currentVersion: '1.9.9', directory, publicKey,
    onChange: state => changes.push(state),
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return routes[url]();
    },
    ...overrides
  });
  return { updater, calls, changes, routes, directory };
}

test('only requests fixed GitHub resources, verifies a signed update, and exposes a private path only on demand', async t => {
  const { updater, calls, changes, directory } = await fixture(t);
  assert.equal(updater.state().status, 'idle');
  assert.equal((await updater.download()).status, 'idle');
  await assert.rejects(updater.verifiedInstaller(), /No verified/);
  const checked = await updater.check();
  assert.equal(checked.status, 'available');
  assert.equal(checked.version, '1.10.0');
  checked.version = '2.0.0';
  const result = await updater.download();
  assert.equal(result.status, 'ready');
  assert.equal(result.progress, 100);
  assert.equal(result.version, '1.10.0');
  assert.deepEqual(Object.keys(result).sort(), ['message', 'progress', 'status', 'version']);
  assert.ok(changes.some(event => event.progress > 0 && event.progress < 99));
  assert.deepEqual(calls.map(call => call.url), [latest, base + sigName, base + name, cdn]);
  assert.ok(calls.every(call => call.options.redirect === 'manual' && call.options.credentials === 'omit'));
  const file = await updater.verifiedInstaller();
  assert.equal(path.basename(file), name);
  assert.equal(path.dirname(path.dirname(file)), directory);
  assert.deepEqual(await fs.readFile(file), binary);
  assert.equal((await updater.check()).status, 'ready');
  assert.equal((await updater.download()).status, 'ready');
  assert.equal(calls.length, 4);
});

test('revalidates exact bytes on disk immediately before handing off', async t => {
  const { updater } = await fixture(t);
  await updater.check();
  await updater.download();
  const file = await updater.verifiedInstaller();
  await fs.writeFile(file, Buffer.alloc(binary.length));
  await assert.rejects(updater.verifiedInstaller(), /verify/);
  assert.equal(updater.state().status, 'error');
  await assert.rejects(updater.verifiedInstaller(), /No verified/);
});

test('rejects an installer under the wrong tag, changed bytes, broken signatures and a different signing key', async t => {
  for (const problem of ['version', 'payload', 'signature', 'key', 'embedded key']) {
    const other = crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' });
    const key = problem === 'embedded key' ? undefined : problem === 'key' ? other : publicKey;
    const { updater, routes, directory } = await fixture(t, { publicKey: key });
    if (problem === 'version') {
      routes[latest] = () => Response.json({ ...release(), tag_name: 'v1.10.1' });
      for (const asset of [name, sigName]) routes[base.replace('1.10.0', '1.10.1') + asset] = routes[base + asset];
    }
    if (problem === 'payload') routes[cdn] = () => new Response(Buffer.alloc(binary.length));
    if (problem === 'signature') routes[base + sigName] = () => new Response('!'.repeat(signature.length));
    assert.equal((await updater.check()).status, 'available');
    assert.match((await updater.download()).message, /verify/);
    assert.equal(updater.state().status, 'error');
    assert.deepEqual(await fs.readdir(directory), []);
    await assert.rejects(updater.verifiedInstaller());
  }
});

test('never stages older or identical versions and rejects ambiguous, unstable or unpublished releases', async t => {
  const { updater, calls, routes } = await fixture(t);
  for (const tag_name of ['v1.9.9', 'v1.9.8', 'v0.99.1000']) {
    routes[latest] = () => Response.json({ ...release(), tag_name });
    assert.equal((await updater.check()).status, 'current');
    assert.equal((await updater.download()).status, 'current');
  }
  for (const fields of [
    { tag_name: 'v01.10.0' }, { tag_name: 'v1.10.0-beta.1' }, { tag_name: 'v1.10.0/other' },
    { tag_name: 'v1.10' }, { tag_name: '1.10.0' }, { tag_name: 'v1.10.0+build' },
    { draft: true }, { prerelease: true }, { assets: [] }, { assets: [release().assets[0]] },
    { assets: [...release().assets, release().assets[1]] },
    { assets: [{ ...release().assets[0], size: 256 * 1024 * 1024 + 1 }, release().assets[1]] }
  ]) {
    routes[latest] = () => Response.json({ ...release(), ...fields });
    assert.equal((await updater.check()).status, 'error');
    assert.equal((await updater.download()).status, 'error');
  }
  assert.ok(calls.every(call => call.url === latest));
});

test('rejects untrusted redirects, redirect loops and oversized or truncated response bodies', async t => {
  const { updater, calls, routes, directory } = await fixture(t);
  await updater.check();
  for (const location of [
    'http://release-assets.githubusercontent.com/insecure',
    'https://release-assets.githubusercontent.com.invalid.example/',
    'https://user@release-assets.githubusercontent.com/',
    'https://release-assets.githubusercontent.com:444/',
    'https://github.com/other/repository',
    'file:///secret'
  ]) {
    routes[base + name] = () => new Response(null, { status: 302, headers: { location } });
    const count = calls.length;
    assert.equal((await updater.download()).status, 'error');
    assert.equal(calls.length, count + 2);
  }
  routes[base + name] = routes[cdn] = () => Response.redirect(cdn);
  assert.equal((await updater.download()).status, 'error');
  for (const length of [binary.length + 1, binary.length - 1]) {
    routes[base + name] = () => new Response(Buffer.alloc(length));
    assert.equal((await updater.download()).status, 'error');
  }
  routes[base + name] = () => new Response(binary, { headers: { 'Content-Length': '999999999' } });
  assert.equal((await updater.download()).status, 'error');
  assert.deepEqual(await fs.readdir(directory), []);
});

test('reports repository availability, rate limits, malformed metadata and network failures, then recovers', async t => {
  const { updater, routes } = await fixture(t);
  for (const [respond, description] of [
    [() => new Response(null, { status: 404 }), /repository/],
    [() => new Response(null, { status: 403 }), /limited/],
    [() => new Response('{'), /unreadable/],
    [() => new Response(Buffer.alloc(1024 * 1024 + 1)), /verify/],
    [() => { throw new Error('private-network-detail'); }, /connection/]
  ]) {
    routes[latest] = respond;
    const result = await updater.check();
    assert.equal(result.status, 'error');
    assert.match(result.message, description);
    assert.doesNotMatch(result.message, /private-network-detail/);
  }
  routes[latest] = () => Response.json(release());
  assert.equal((await updater.check()).status, 'available');
});

test('busy calls never overlap a pending check or download', async t => {
  const { updater, calls } = await fixture(t);
  const checking = updater.check();
  assert.equal((await updater.check()).status, 'checking');
  await checking;
  assert.equal(calls.length, 1);
  const downloading = updater.download();
  assert.equal((await updater.check()).status, 'downloading');
  assert.equal((await updater.download()).status, 'downloading');
  await assert.rejects(updater.verifiedInstaller(), /No verified/);
  assert.equal((await downloading).status, 'ready');
  assert.equal(calls.length, 4);
});

test('cleanup removes only old Campfire-staged installers and keeps unrelated files', async t => {
  const { cleanupStale } = require('../desktop/updates.cjs');
  const { updater, directory } = await fixture(t);
  await updater.check();
  await updater.download();
  const file = await updater.verifiedInstaller();
  const other = path.join(path.dirname(file),'notes.txt');
  await fs.writeFile(other,'untouched');
  await cleanupStale(directory);
  assert.deepEqual(await fs.readFile(file),binary);
  await fs.utimes(file,new Date(1),new Date(1));
  await cleanupStale(directory);
  await assert.rejects(fs.stat(file),{ code:'ENOENT' });
  assert.equal(await fs.readFile(other,'utf8'),'untouched');
});
