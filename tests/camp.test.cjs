'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { loadHistory, saveHistory, updateHistory } = require('../desktop/history.cjs')
const { changeCamp, badges } = require('../ui/camp.mjs')
const { kindOf } = require('../ui/kinds.mjs')
const { destinationFor } = require('../desktop/folders.cjs')

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'camp-test-'))
  t.after(() => fs.rm(root,{recursive:true,force:true,maxRetries:4}))
  return {root, file:path.join(root,'campfire.json')}
}

test('v0.3 profile migration keeps lifetime rewards, counts known sizes and saves shop purchases exactly once',async t=>{
  const {root,file} = await fixture(t)
  const items = [{id:'a',name:'fox.png',status:'completed',received:101,browser:true},
    {id:'b',name:'tree.png',status:'completed',received:1234,retryCount:1}]
  await fs.writeFile(file,JSON.stringify({items,marshmallows:10,automatic:false,folder:root}))
  const history = await loadHistory(file,root)
  assert.equal(history.organize,false)
  assert.equal(history.closeToTray,false)
  assert.deepEqual(history.camp.stats,{files:10,bytes:1335,largest:1234,organized:0,browser:1,retried:1})
  assert.throws(()=>changeCamp(history,'companion','fox'))
  changeCamp(history,'unlock','fox')
  changeCamp(history,'unlock','fox')
  assert.equal(history.marshmallows,2)
  assert.throws(()=>changeCamp(history,'unlock','owl'))
  assert.throws(()=>changeCamp(history,'weather','__proto__'))
  assert.throws(()=>changeCamp(history,'unlock','toString'))
  changeCamp(history,'weather','snow')
  updateHistory(history,[])
  await saveHistory(file,history)
  const next=await loadHistory(file,root)
  assert.equal(next.marshmallows,2)
  assert.deepEqual(next.camp,history.camp)
  assert.equal(next.camp.weather,'snow')
  assert.equal(next.camp.companion,'fox')
  assert.deepEqual(next.camp.owned,['fox'])
  changeCamp(next,'companion','none')
  changeCamp(next,'companion','fox')
  assert.equal(next.marshmallows,2)
  assert.equal(next.automatic,false)
})

test('one transition earns one reward and statistics survive clearing the list',async t=>{
  const {root,file}=await fixture(t)
  const state=await loadHistory(file,root)
  const done={id:'file',name:'river.mp4',received:100000001,status:'completed',organize:true}
  updateHistory(state,[{...done,status:'paused'}])
  updateHistory(state,[done])
  updateHistory(state,[{...done}])
  updateHistory(state,[])
  assert.equal(state.marshmallows,1)
  assert.equal(state.camp.stats.files,1)
  assert.equal(state.camp.stats.organized,1)
  assert.equal(state.camp.stats.largest,done.received)
  assert.equal(badges(state.camp).filter(b=>b.earned).length,2)
  changeCamp(state,'unlock','frog')
  assert.equal(state.marshmallows,0)
  await saveHistory(file,state)
  assert.deepEqual((await loadHistory(file,root)).camp,state.camp)
})

test('folders are fixed, optional and never follow a category junction or a conflicting file',async t=>{
  const {root}=await fixture(t)
  assert.equal(kindOf('報告.PDF'),'Documents')
  assert.equal(kindOf('day.tar.Gz'),'Archives')
  assert.equal(kindOf('.env'),'Other')
  assert.equal(kindOf('x.__proto__'),'Other')
  const item={directory:root,name:'image.weBp',organize:false}
  assert.equal(await destinationFor(item),root)
  assert.deepEqual(await fs.readdir(root),[])
  item.organize=true
  assert.equal(await destinationFor(item),path.join(root,'Images'))
  assert.equal(await destinationFor(item),path.join(root,'Images'))
  await fs.writeFile(path.join(root,'Documents'),'existing')
  item.name='notes.txt'
  assert.equal(await destinationFor(item),root)
  assert.equal(item.organize,false)
  const elsewhere=path.join(root,'elsewhere')
  await fs.mkdir(elsewhere)
  await fs.symlink(elsewhere,path.join(root,'Video'),process.platform==='win32'?'junction':'dir')
  item.name='movie.mp4'
  item.organize=true
  assert.equal(await destinationFor(item),root)
  assert.equal(item.organize,false)
})
