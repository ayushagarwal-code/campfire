'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createManager } = require('../desktop/downloads.cjs');
const { loadHistory, saveHistory, updateHistory, publicItem } = require('../desktop/history.cjs');

async function fixture(t) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'campfire-history-'));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  return { folder, file: path.join(folder, 'campfire.json') };
}

test('each completion earns one marshmallow, including concurrent jobs and retries', () => {
  const done = { id: 'first', status: 'completed' };
  const other = { id: 'second', status: 'error' };
  const history = { items: [done, other], marshmallows: 5 };
  const active = { ...other, status: 'downloading' };
  assert.equal(updateHistory(history, [active, done]), true);
  assert.equal(updateHistory(history, [{ ...active, speed: 500 }, done]), false);
  assert.equal(history.marshmallows, 5);
  const allDone = [{ ...done, id: 'third' }, { ...done, id: 'second' }, done];
  updateHistory(history, allDone);
  updateHistory(history, [...allDone].reverse());
  updateHistory(history, []);
  assert.equal(history.marshmallows, 7);
});

test('history retains the destination and retry links while redacting completed links', async t => {
  const { folder, file } = await fixture(t);
  const job = {
    id: '1', name: 'test.txt', status: 'completed', received: 4, total: 4, speed: 0,
    createdAt: 4, completedAt: 10, path: path.join(folder, 'test.txt'),
    url: 'https://example.org/test.txt?token=private', error: ''
  };
  const failed = { id: '2', name: 'try.txt', status: 'error', url: 'https://example.org/try.txt' };
  await saveHistory(file, { folder, marshmallows: 42, automatic: false, items: [job, failed] });
  assert.doesNotMatch(await fs.readFile(file, 'utf8'), /token|private/);
  const restored = await loadHistory(file, os.homedir());
  assert.equal(restored.folder, folder);
  assert.equal(restored.marshmallows, 42);
  assert.equal(restored.automatic, false);
  const manager = createManager({ initialItems: restored.items, getDirectory: () => folder });
  const [done, retryable] = manager.list();
  assert.equal(done.path, job.path);
  assert.equal(retryable.url, failed.url);
  for (const item of [job, retryable]) {
    assert.ok(!('url' in publicItem(item)));
    assert.ok(!('path' in publicItem(item)));
  }
  await manager.shutdown();
});

test('launching with no history or damaged history falls back to an empty state', async t => {
  const { folder, file } = await fixture(t);
  const initial = { folder, marshmallows: 0, automatic: true, items: [], browserResume:false, organize:false,
    closeToTray:false, setupComplete:false, theme:'dark', notifications:false,
    camp:{owned:[],companion:'none',weather:'clear', stats:{files:0,bytes:0,largest:0,browser:0,retried:0,organized:0}},
    limits:{ concurrent:3, connections:4, speed:0, retries:3 } };
  assert.deepEqual(await loadHistory(file, folder), initial);
  await fs.writeFile(file, '{');
  assert.deepEqual(await loadHistory(file, folder), initial);
  const [backup] = await fs.readdir(folder);
  assert.match(backup, /^campfire\.json\.invalid-/);
  assert.equal(await fs.readFile(path.join(folder, backup), 'utf8'), '{');
  await fs.writeFile(file, JSON.stringify({ folder: '../relative', marshmallows: -1, items: 'bad' }));
  assert.deepEqual(await loadHistory(file, folder), {...initial,setupComplete:true});
});
