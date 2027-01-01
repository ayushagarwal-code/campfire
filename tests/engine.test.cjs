'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { createManager } = require('../desktop/downloads.cjs');
const { loadHistory, saveHistory, publicItem } = require('../desktop/history.cjs');

const data = Buffer.alloc(4 * 1024 * 1024 + 177);
for (let i = 0; i < data.length; i++) data[i] = (i ^ (i >>> 12)) % 251;
const limits = { concurrent:1, connections:4, speed:0, retries:1 };

async function until(fn, ms = 9000) {
  const deadline = Date.now() + ms;
  while (!fn()) {
    if (Date.now() >= deadline) assert.fail('Timed out waiting for ' + fn.toString());
    await sleep(15);
  }
}

async function setup(t, handler) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(),'campfire-v3-'));
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({url:req.url,range:req.headers.range,validator:req.headers['if-range']});
    handler(req, res, requests);
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const managers = [];
  t.after(async () => {
    await Promise.all(managers.map(m => m.shutdown()));
    server.closeAllConnections();
    server.close();
    await fs.rm(directory,{recursive:true,force:true,maxRetries:5});
  });
  function manager(overrides) {
    const m = createManager({ getDirectory:()=>directory, limits, ...overrides });
    managers.push(m);
    return m;
  }
  return { directory, requests, manager, url:'http://127.0.0.1:'+server.address().port };
}

function rangeServer(req,res) {
  const parts = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range);
  let offset = parts ? +parts[1] : 0;
  const end = parts ? +parts[2]+1 : data.length;
  const headers = {
    'Accept-Ranges':'bytes', 'Content-Type':'application/zip', ETag:'"revision1"', 'Content-Length':end-offset
  };
  if (parts) headers['Content-Range'] = 'bytes '+offset+'-'+(end-1)+'/'+data.length;
  res.writeHead(parts ? 206 : 200, headers);
  const timer = setInterval(() => {
    const next = Math.min(end, offset + 32768);
    res.write(data.subarray(offset,next));
    offset = next;
    if (offset === end) { clearInterval(timer); res.end(); }
  }, 12);
  res.on('close',()=>clearInterval(timer));
}

test('queue is FIFO, pauses free slots, and queued cancellation never opens the URL', async t => {
  const responses = new Map();
  const { manager, url, requests } = await setup(t, (req,res) => {
    responses.set(req.url,res);
    res.write('a');
  });
  const m = manager();
  const a = m.add(url+'/a');
  const b = m.add(url+'/b');
  const c = m.add(url+'/c');
  const d = m.add(url+'/d');
  m.startPending(); // A browser offer may already be queued before startup completes.
  await until(()=>responses.has('/a'));
  assert.deepEqual(m.list().map(i=>i.queuePosition),[3,2,1,undefined]);
  m.cancel(c);
  m.pause(a);
  await until(()=>responses.has('/b'));
  m.resume(a);
  assert.equal(m.list().find(i=>i.id===a).queuePosition,2);
  m.setLimits({...limits,concurrent:2});
  await until(()=>responses.has('/d'));
  responses.get('/b').end('b');
  await until(()=>m.list().find(i=>i.id===a).status==='downloading');
  responses.get('/a').end('b');
  responses.get('/d').end('b');
  await until(()=>m.list().filter(i=>i.status==='completed').length===3);
  assert.deepEqual(requests.map(r=>r.url),['/a','/b','/d']);
  assert.equal(m.list().find(i=>i.id===c).status,'canceled');
  assert.ok(b && d);
});

test('retries are bounded, release their queue slot and never retry a 403', async t => {
  const { manager, url, requests } = await setup(t,(req,res,seen) => {
    if (req.url==='/deny') return res.writeHead(403).end();
    if (req.url==='/busy' || seen.length===1) return res.writeHead(503,{'Retry-After':req.url==='/busy'?'0':'1'}).end();
    res.end('ok');
  });
  const m=manager();
  m.add(url+'/retry');
  m.add(url+'/deny');
  m.add(url+'/busy');
  await until(()=>m.list().some(i=>i.status==='retrying'));
  await until(()=>m.list().every(i=>['error','completed'].includes(i.status)));
  assert.equal(requests.filter(r=>r.url==='/deny').length,1);
  assert.equal(requests.filter(r=>r.url==='/busy').length,2);
  assert.equal(requests.filter(r=>r.url==='/retry').length,2);
  assert.equal(m.list().find(i=>i.name==='retry').status,'completed');
  assert.equal(requests[1].url,'/deny');
});

test('cancelling during a backoff prevents the scheduled retry', async t=>{
  const { manager, url, requests } = await setup(t,(_,res)=>res.writeHead(429,{'Retry-After':'1'}).end());
  const m=manager();
  const id=m.add(url+'/429');
  await until(()=>m.list()[0].status==='retrying');
  m.cancel(id);
  await sleep(1150);
  assert.equal(m.list()[0].status,'canceled');
  assert.equal(requests.length,1);
});

test('changing a shared speed cap wakes a running transfer without restarting it', async t=>{
  const { manager, url, requests } = await setup(t,(_,res)=>res.end(data.subarray(0,128000)));
  const m=manager({limits:{...limits,speed:16}});
  m.add(url+'/slow');
  await until(()=>requests.length===1);
  await sleep(120);
  assert.equal(m.list()[0].status,'downloading');
  m.setLimits(limits);
  await until(()=>m.list()[0].status==='completed');
  assert.equal(requests.length,1);
});

test('parallel download saves checkpoints, resumes across a process restart, and publishes exact bytes', async t=>{
  const {manager,url,requests,directory}=await setup(t,rangeServer);
  const history=path.join(directory,'campfire.json');
  const first=manager();
  const id=first.add(url+'/camp.zip');
  await until(()=>first.list()[0].received>=256*1024);
  assert.equal(first.list()[0].connections,4);
  first.pause(id);
  await first.shutdown({preserve:true});
  const old=first.list()[0];
  assert.equal(old.status,'paused');
  assert.ok(old.partial.saved.parts.some(p=>p.next>p.start));
  await saveHistory(history,{folder:directory,items:first.list(),limits,marshmallows:4});
  const resume=await loadHistory(history,directory);
  assert.deepEqual(resume.limits,limits);
  const marker=requests.length;
  const second=manager({initialItems:resume.items});
  second.startPending();
  assert.equal(second.list()[0].status,'paused');
  assert.equal(requests.length,marker);
  second.resume(id);
  await until(()=>second.list()[0].status==='completed');
  const ranges=requests.slice(marker).filter(r=>r.range);
  assert.ok(ranges.length);
  for (const part of old.partial.saved.parts.filter(p=>p.next < p.end && p.next!==0)) {
    assert.ok(ranges.some(r=>r.range==='bytes='+part.next+'-'+(part.end-1) && r.validator==='"revision1"'));
  }
  assert.deepEqual(await fs.readFile(second.list()[0].path),data);
  assert.deepEqual((await fs.readdir(directory)).sort(),['camp.zip','campfire.json']);
});

test('automatic browser restart encrypts the link, repeats validation and resumes without credentials', async t=>{
  const {manager,url,requests,directory}=await setup(t,rangeServer);
  const history=path.join(directory,'campfire.json');
  const browserRequest=(u,options,cb)=>http.get(url+u.pathname,options,cb);
  const first=manager({browserRequest});
  const trial=await first.prepareBrowser({url:'https://example.org/warm.zip?secret=private',filename:'warm.zip',
    total:data.length,mime:'application/zip'});
  trial.commit();
  await until(()=>first.list()[0].received>=256*1024);
  await first.shutdown({preserve:true,rememberBrowser:true});
  const item=first.list()[0];
  assert.equal(item.status,'queued');
  const state={items:[item],folder:directory,marshmallows:2,browserResume:true,limits};
  // Stand-in for Electron safeStorage. The installed Windows check uses DPAPI.
  const strings=new Map();
  const protection={
    encryptString(text){strings.set('opaque',text);return Buffer.from('opaque')},
    decryptString(bytes){return strings.get(bytes.toString())}
  };
  await saveHistory(history,state,protection);
  assert.doesNotMatch(await fs.readFile(history,'utf8'),/example.org|secret=|private/);
  assert.equal((await loadHistory(history,directory)).items.length,0);
  assert.ok(!('partial' in publicItem(item)));
  const restored=await loadHistory(history,directory,protection);
  const second=manager({browserRequest,initialItems:restored.items});
  const marker=requests.length;
  second.startPending();
  await until(()=>second.list()[0].status==='completed');
  assert.ok(requests.slice(marker).some(r=>r.range && r.validator==='"revision1"'));
  assert.deepEqual(await fs.readFile(second.list()[0].path),data);
});

test('a foreign file replacing the partial is left untouched and a fresh download is started', async t=>{
  const {manager,url,directory}=await setup(t,rangeServer);
  const first=manager();
  first.add(url+'/safe.zip');
  await until(()=>first.list()[0].received>=65536);
  await first.shutdown({preserve:true});
  const [part]=await fs.readdir(directory);
  await fs.rename(path.join(directory,part),path.join(directory,'moved'));
  await fs.writeFile(path.join(directory,part),'preserve me');
  const [record]=first.list();
  const second=manager({initialItems:[{...record,resumeOnOpen:true}]});
  second.startPending();
  await until(()=>second.list()[0].status==='completed');
  assert.equal(await fs.readFile(path.join(directory,part),'utf8'),'preserve me');
  assert.deepEqual(await fs.readFile(second.list()[0].path),data);
});

test('save and quit preserves FIFO order after pausing and rejoining the queue', async t => {
  const { manager, url, directory, requests } = await setup(t,(req,res) => res.write('started'));
  const m = manager();
  const first = m.add(url+'/one');
  m.add(url+'/two');
  m.add(url+'/three');
  m.pause(first);
  m.resume(first);
  await until(()=>requests.some(r=>r.url==='/two'));
  await m.shutdown({preserve:true});
  const history = path.join(directory,'history.json');
  await saveHistory(history,{items:m.list(),folder:directory,marshmallows:0});
  const restored = manager({initialItems:(await loadHistory(history,directory)).items});
  restored.startPending();
  const positions = Object.fromEntries(restored.list().map(i=>[i.name,i.queuePosition]));
  assert.deepEqual(positions,{one:2,two:undefined,three:1});
});

test('retry with a new folder recovers from an unavailable checkpoint directory', async t => {
  const { manager, url, directory } = await setup(t,(_,res)=>res.end('saved'));
  const previous = { id:'file',name:'old.zip',url:url+'/new.zip',status:'error',
    directory:path.join(directory,'removed'),partial:{saved:{v:1}} };
  const m = manager({initialItems:[previous]});
  m.retry('file');
  await until(()=>m.list()[0].status==='completed');
  assert.equal(await fs.readFile(path.join(directory,'new.zip'),'utf8'),'saved');
});
