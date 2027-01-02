'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const net = require('node:net')
const { once } = require('node:events')
const { setTimeout: sleep } = require('node:timers/promises')
const { listenBrowser, encode } = require('../desktop/browser.cjs')
const { saveHistory } = require('../desktop/history.cjs')

test('only the bundled extension can connect through either Windows browser registration', async () => {
  const manifest = require('../extension/manifest.json')
  const host = require('../build/native-host.json')
  const digest = crypto.createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex')
  const id = digest.slice(0,32).replace(/./g, digit => String.fromCharCode(97 + Number.parseInt(digit,16)))
  assert.deepEqual(host.allowed_origins, ['chrome-extension://' + id + '/'])
  assert.equal(host.name, 'app.campfire.downloads')
  assert.equal(host.path, 'CampfireBridge.exe')
  assert.deepEqual(manifest.permissions.slice().sort(), ['contextMenus','downloads','nativeMessaging','storage'])
  assert.equal(manifest.host_permissions, undefined)
  assert.equal(manifest.version, require('../package.json').version)
  const installer = await fs.readFile(path.join(__dirname,'../build/installer.nsh'), 'utf8')
  for (const vendor of ['Google\\Chrome', 'Microsoft\\Edge']) {
    assert.ok(installer.includes(vendor + '\\NativeMessagingHosts\\' + host.name))
  }
  const helper = await fs.readFile(path.join(__dirname,'../native/bridge.go'), 'utf8')
  assert.ok(helper.includes(host.allowed_origins[0]))
})

const offer = {type:'offer', url:'https://example.com/file.zip', total:100, filename:'file.zip', mime:'application/zip'}
async function setup(t, options = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fire-'))
  let active = true
  let actions = []
  const host = await listenBrowser(dir, {
    version: '0.2.0', canAccept: () => active, prepareFolder: async () => {},
    manager: {
      async prepareBrowser(data) {
        actions.push('prepare')
        return { commit() { actions.push('commit'); return 'id' }, async abort() { actions.push('abort') } }
      },
      cancel(id) { actions.push('cancel:' + id) }
    }, ...options
  })
  const socket = net.connect(host.endpoint)
  await once(socket, 'connect')
  t.after(async () => {
    socket.destroy()
    host.close()
    await fs.rm(dir, { recursive:true, force:true, maxRetries:5 })
  })
  async function reply(data) {
    const reading = once(socket,'data')
    socket.write(Buffer.isBuffer(data) ? data : encode(data))
    const [msg] = await reading
    assert.equal(msg.readUInt32LE(),msg.length-4)
    return JSON.parse(msg.subarray(4)).type
  }
  return {dir, socket, reply, actions, stop:()=>{active=false}}
}

test('each port can commit one verified download and can cancel if the browser fails to relinquish it', async t => {
  const {socket, reply, actions} = await setup(t)
  const frame = encode(offer)
  socket.write(frame.subarray(0,2))
  assert.equal(await reply(frame.subarray(2)),'ready')
  assert.deepEqual(actions,['prepare'])
  assert.equal(await reply({type:'commit'}),'accepted')
  const ended = once(socket, 'end')
  socket.write(encode({type:'abort'}))
  await ended
  assert.deepEqual(actions,['prepare','commit','cancel:id'])
})

test('a failed connection check or malformed request cannot start a download', async t => {
  for (const [request,result] of [[{type:'ping'},'pong'], [{type:'commit'},'fallback'],
    [{...offer, total:-5},'fallback'], [Buffer.from([255,255,255,255]),'fallback']]) {
    const { reply, actions } = await setup(t)
    assert.equal(await reply(request),result)
    assert.deepEqual(actions,[])
  }
})

test('closing or a dropped connection releases a provisional transfer', async t => {
  for (const disconnect of [false,true]) {
    const {socket, reply, actions, stop} = await setup(t)
    assert.equal(await reply(offer),'ready')
    if (disconnect) socket.destroy()
    else { stop(); assert.equal(await reply({type:'commit'}),'fallback') }
    for (let n=0;n<50 && actions.length<2;n++) await sleep(10)
    assert.deepEqual(actions,['prepare','abort'])
  }
})

test('an unresponsive server returns the download to the browser and aborts its check', async t => {
  let aborted = false
  const {reply} = await setup(t, {timeout:100,manager:{prepareBrowser:(_data,{signal})=>new Promise((_, reject)=>{
    signal.addEventListener('abort',()=>{aborted=true;reject(new Error())})
  })}})
  assert.equal(await reply(offer),'fallback')
  assert.ok(aborted)
})

test('automatically captured URLs never reach disk or the download list after restart', async t => {
  const {dir} = await setup(t)
  const file = path.join(dir,'history.json')
  const job = { id:'item', browser:true, name:'report.zip', url:'https://example.org/?token=private' }
  await saveHistory(file,{folder:dir, marshmallows:1, items:[
    {...job,status:'completed',path:path.join(dir,job.name)}, {...job,id:'retry',status:'error'}
  ]})
  const saved = await fs.readFile(file,'utf8')
  assert.doesNotMatch(saved,/token=private|example.org|retry/)
  assert.equal(JSON.parse(saved).items[0].browser,true)
})
