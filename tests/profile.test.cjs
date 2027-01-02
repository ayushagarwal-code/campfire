'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const { setTimeout: sleep } = require('node:timers/promises');
const { EventEmitter } = require('node:events');
const { openRepository } = require('../desktop/repositories/profile.cjs');
const { openProfile } = require('../desktop/services/profile.cjs');
const { completionAlerts, openBrowser } = require('../desktop/services/integration.cjs');
const { updateHistory, publicItem } = require('../desktop/history.cjs');
const { createManager } = require('../desktop/downloads.cjs');

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'Campfire SQLite '));
  t.after(() => fs.rm(dir, {recursive:true, force:true, maxRetries:5}));
  const db = path.join(dir, 'campfire.sqlite');
  const file = path.join(dir, 'campfire.json');
  const open = (key, warning) => openProfile(dir, dir, key, warning);
  return {dir, db, file, open};
}
const testProtection = {
  encryptString: data => Buffer.from(data),
  decryptString: buffer => buffer.toString()
};
const item = i => ({id:'id-'+i, name:"' OR 1=1 --.txt", status:'completed', received:10});

test('SQLite migration, bounded paging, insert, edit, delete and parameterized names', async t => {
  const {db} = await fixture(t);
  const repository = openRepository(db);
  try {
    assert.equal(repository.load(), undefined);
    const items = Array.from({length:211}, (_,i) => item(i));
    repository.commit({items, marshmallows:211});
    assert.deepEqual(repository.load().items,items);
    assert.equal(repository.list().length,100);
    assert.equal(repository.list(200).length,11);
    assert.throws(() => repository.list(-1));
    assert.throws(() => repository.list(0,101));
    items.splice(10,50);
    items[100].name = 'Edited';
    repository.commit({items, marshmallows:211});
    assert.deepEqual(repository.load(),{items,marshmallows:211});
  } finally { repository.close(); }
});

test('An invalid row rolls back the balance and the entire transfer list. Stale writers cannot overwrite it.', async t => {
  const { db } = await fixture(t);
  const a = openRepository(db), b = openRepository(db);
  try {
    const original = {items:[item(1)], marshmallows:1};
    a.load();
    a.commit(original);
    assert.deepEqual(b.load(),original);
    assert.throws(() => a.commit({items:[{...item(2), status:'unknown'},item(3)], marshmallows:2}));
    assert.throws(() => a.commit({items:[item(1),item(1)], marshmallows:2}), /Duplicate/);
    assert.throws(() => a.commit({items:[], marshmallows:-1}));
    assert.deepEqual(a.load(),original);
    a.commit({items:[], marshmallows:4});
    assert.throws(() => b.commit(original),/Another process/);
    assert.deepEqual(b.load(),{items:[], marshmallows:4});
  } finally { a.close(); b.close(); }
});

test('Old profile migrates once, protects links and keeps completed rewards and the pre-update copy',async t => {
  const {dir, db, file, open} = await fixture(t);
  const url = 'https://example.org/somefile?private=167';
  const data = {marshmallows:7,automatic:false,organize:true,items:[
    {...item(2),directory:dir,status:'paused',url,resumeOnOpen:true},item(1)
  ]};
  await fs.writeFile(file,'\uFEFF'+JSON.stringify(data));
  await fs.copyFile(file,file+'.before-update');
  let s = await open(testProtection);
  try {
    assert.equal(s.history.setupComplete,true);
    assert.equal(s.history.items[0].url,url);
    assert.ok(!('url' in publicItem(s.history.items[0])));
    s.history.notifications = true;
    s.history.theme = 'light';
    updateHistory(s.history,[item(2),item(1)]);
    updateHistory(s.history,[item(2),item(1)]);
    s.commit(s.history);
    // Model interruption before the delayed JSON backup.
  } finally { s.close(); }
  assert.equal((await fs.readFile(db)).includes(url),false);
  assert.equal((await fs.readFile(file)).includes(url),false);
  assert.equal((await fs.readFile(file+'.before-update')).includes(url),true);
  s = await open(testProtection);
  try {
    assert.equal(s.history.marshmallows,8);
    assert.equal(s.history.items[0].status,'completed');
    assert.equal(s.history.notifications,true);
    assert.equal(s.history.theme,'light');
    assert.equal(s.history.automatic,false);
    assert.equal(s.history.organize,true);
  } finally { s.close(); }
});

test('A wrong account cannot discard a protected link. Browser secrets require opt-in.', async t => {
  const {dir,open,file} = await fixture(t);
  const s = await open(testProtection);
  try {
    assert.equal(s.history.setupComplete,false);
    s.history.items = [1,2].map(i => ({...item(i),status:'paused',url:'https://example.org/'+i,directory:dir,browser:i===2}));
    s.commit(s.history);
    await s.flush();
    assert.equal(JSON.parse(await fs.readFile(file)).items.length,1);
    s.history.browserResume = true;
    s.commit(s.history);
    await s.flush();
    assert.equal(JSON.parse(await fs.readFile(file)).items.length,2);
  } finally { s.close(); }
  await assert.rejects(open({decryptString(){throw new Error('other user');}}),/unlock/);
  await assert.rejects(open(null),/unavailable/);
  const again = await open(testProtection);
  assert.equal(again.history.items[1].restoredBrowser,true);
  again.close();
});

test('A corrupt database is quarantined and recovered jobs remain paused without network access', async t => {
  const {dir,db,open} = await fixture(t);
  const s = await open();
  s.history.items = ['queued','scheduled','downloading','paused'].map((status,i) => ({
    ...item(i), status, directory:dir, url:'https://example.org/'+i,startAt:Date.now()+10000
  }));
  s.commit(s.history);
  await s.flush();
  s.close();
  await fs.writeFile(db,'damaged data');
  const warnings = [];
  const recovered = await open(null, warning => warnings.push(warning));
  try {
    assert.equal(warnings.length,1);
    assert.ok((await fs.readdir(dir)).some(name=>name.includes('.damaged-')));
    const manager = createManager({initialItems:recovered.history.items,getDirectory:()=>dir});
    manager.startPending();
    assert.deepEqual(manager.list().map(i=>i.status),Array(4).fill('paused'));
    await manager.shutdown({preserve:true});
  } finally { recovered.close(); }
});

test('Refuse to overwrite an unreadable legacy file or downgrade a future database', async t => {
  const {db,open,file} = await fixture(t);
  await fs.writeFile(file,'broken');
  await assert.rejects(open(),/damaged/);
  assert.equal(await fs.readFile(file,'utf8'),'broken');
  const database = new DatabaseSync(db);
  database.exec('PRAGMA user_version=99');
  database.close();
  await assert.rejects(open(),/newer/);
});

test('Desktop alerts group completions, open the app on click and cancel cleanly', async () => {
  const shown = [];
  let clicks = 0;
  class Notification extends EventEmitter {
    static isSupported() { return true; }
    constructor(options) { super(); this.options = options; }
    show() { shown.push(this); }
    close() {}
  }
  const alerts = completionAlerts(Notification,()=>clicks++,5);
  alerts.add(1);
  alerts.add(2);
  await sleep(30);
  assert.equal(shown.length,1);
  assert.equal(shown[0].options.title,'3 downloads complete');
  shown[0].emit('click');
  assert.equal(clicks,1);
  alerts.add(4);
  alerts.clear();
  await sleep(30);
  assert.equal(shown.length,1);
  await assert.rejects(openBrowser('untrusted'),/Choose Chrome/);
});
