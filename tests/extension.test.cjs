'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { setImmediate: turn } = require('node:timers/promises')

const worker = fs.readFileSync(path.join(__dirname, '..', 'extension', 'worker.js'), 'utf8')
const fixture = {
  id: 31,
  state: 'in_progress',
  danger: 'safe',
  paused: false,
  incognito: false,
  url: 'https://example.org/start',
  finalUrl: 'https://cdn.example.org/archive.zip#private',
  filename: 'C:\\Users\\Lee\\Downloads\\Archive (1).zip',
  referrer: 'https://example.org/account',
  totalBytes: 195380,
  mime: 'Application/Zip; charset=binary'
}

function event() {
  let listener
  return {
    addListener(fn) { listener = fn },
    emit(...args) { return listener(...args) }
  }
}

// Run the real service worker with a fresh extension context for each case.
function browser({ enabled = true, sites = [], fail = '' } = {}) {
  const items = new Map()
  const ports = []
  const actions = []
  const timers = new Map()
  const downloads = {
    onCreated: event(),
    onChanged: event(),
    async search({ id }) {
      const item = items.get(id)
      return item ? [{ ...item }] : []
    },
    async pause(id) {
      actions.push(['pause', id])
      if (fail === 'pause') throw new Error('Download finished')
      items.get(id).paused = true
      downloads.onChanged.emit({ id, paused: { current: true } })
    },
    async resume(id) {
      actions.push(['resume', id])
      items.get(id).paused = false
      downloads.onChanged.emit({ id, paused: { current: false } })
    },
    async cancel(id) {
      actions.push(['cancel', id])
      if (fail === 'cancel') throw new Error('Cannot cancel')
      items.get(id).state = 'interrupted'
      downloads.onChanged.emit({ id, state: { current: 'interrupted' } })
    }
  }
  const storage = { local: { async get() { return { enabled, sites } } }, onChanged: event() }
  const contextMenus = {
    onClicked: event(), removeAll(callback) { this.menu = null; callback() },
    create(options) { this.menu = structuredClone(options) }
  }
  const action = {
    async setBadgeText({ text }) { this.text = text },
    async setTitle({ title }) { this.title = title },
    async setBadgeBackgroundColor() {}
  }
  const runtime = {
    onInstalled: event(),
    getURL: name => 'chrome-extension://example/'+name,
    onMessage: event(),
    connectNative(host) {
      if (fail === 'connect') throw new Error('Native messaging missing')
      const port = {
        host, messages: [], onMessage: event(), onDisconnect: event(),
        postMessage(message) {
          if (fail === 'post') throw new Error('Disconnected')
          this.messages.push(structuredClone(message))
        },
        disconnect() { this.disconnected = true }
      }
      ports.push(port)
      return port
    }
  }
  vm.runInNewContext(worker, {
    chrome: { downloads, runtime, storage, contextMenus, action },
    URL,
    setTimeout(fn, ms) { timers.set(fn, ms); return fn },
    clearTimeout(fn) { timers.delete(fn) }
  })
  function create(changes = {}) {
    const item = { ...fixture, ...changes }
    items.set(item.id, item)
    downloads.onCreated.emit({ ...item })
    return item
  }
  function timeout(ms) {
    const [fire] = [...timers].find(([, delay]) => delay === ms)
    timers.delete(fire)
    fire()
  }
  async function check() {
    return new Promise(resolve => {
      assert.equal(runtime.onMessage.emit({ type: 'check' }, {}, value => resolve(structuredClone(value))), true)
    })
  }
  function send(url) {
    return new Promise(resolve => {
      const sender = { url: runtime.getURL('popup.html') }
      assert.equal(runtime.onMessage.emit({ type: 'send', url }, sender, value => resolve(structuredClone(value))), true)
    })
  }
  return { create, ports, actions, downloads, storage, timers, timeout, check, send, contextMenus, action, runtime }
}

test('passes only the final link and file details, then cancels only after acceptance', async () => {
  const b = browser()
  const item = b.create()
  b.downloads.onCreated.emit(item)
  await turn()
  assert.equal(b.ports.length, 1)
  const [port] = b.ports
  assert.equal(port.host, 'app.campfire.downloads')
  assert.deepEqual(port.messages, [{
    type: 'offer', url: 'https://cdn.example.org/archive.zip',
    filename: 'Archive (1).zip', mime: 'application/zip', total: 195380
  }])
  assert.equal(item.paused, true)
  port.onMessage.emit({ type: 'ready' })
  await turn()
  assert.deepEqual(port.messages[1], { type: 'commit' })
  assert.deepEqual(b.actions, [['pause', 31]])
  port.onMessage.emit({ type: 'accepted' })
  await turn()
  assert.deepEqual(b.actions, [['pause', 31], ['cancel', 31]])
  assert.equal(port.disconnected, true)
  assert.equal(b.timers.size, 0)
})

test('does not touch private windows, unsafe files, unsupported URLs or disabled downloads', async () => {
  const b = browser()
  const cases = [
    { incognito: true }, { paused: true }, { byExtensionId: 'another' },
    { state: 'complete' }, { state: 'interrupted' }, { danger: 'uncommon' },
    { danger: 'blockedTooLarge' }, { danger: 'accepted' }, { danger: undefined },
    { url: 'blob:https://example.org/123' }, { finalUrl: 'blob:https://example.org/123' },
    { url: 'data:text/plain,file' }, { url: 'file:///C:/archive.zip' },
    { finalUrl: 'http://example.org/archive.zip' }, { finalUrl: 'https://uid:secret@example.org/' },
    { url: 'https://uid:secret@example.org/' }, { mime: 'text/html; charset=UTF-8' },
    { filename: 'plugin.crx' }, { finalUrl: 'https://cdn.example.org/plugin.xpi' },
    { filename: 'Setup.exe' }, { finalUrl: 'https://cdn.example.org/script.js' }
  ]
  cases.forEach((changes, i) => b.create({ id: i, ...changes }))
  const off = browser({ enabled: false })
  off.create()
  await turn()
  for (const state of [b, off]) {
    assert.equal(state.actions.length, 0)
    assert.equal(state.ports.length, 0)
  }
})

test('a failed pause or a completed tiny file never produces an offer or a resume', async () => {
  const b = browser({ fail: 'pause' })
  b.create()
  const tiny = browser()
  tiny.create().state = 'complete'
  await turn()
  assert.deepEqual(b.actions, [['pause', 31]])
  assert.deepEqual(tiny.actions, [])
  assert.equal(b.ports.length + tiny.ports.length, 0)
})

test('failed connection, rejection, disconnect and timeouts resume only the owned pause', async () => {
  for (const fail of ['connect', 'post', 'disconnect', 'offer timeout', 'fallback', 'bad reply', 'commit timeout', 'cancel']) {
    const b = browser({ fail })
    const item = b.create()
    await turn()
    const [port] = b.ports
    if (fail === 'disconnect') port.onDisconnect.emit()
    if (fail === 'offer timeout') b.timeout(15000)
    if (fail === 'fallback') port.onMessage.emit({ type: 'fallback' })
    if (fail === 'bad reply') port.onMessage.emit({ type: 'accepted' })
    if (fail === 'commit timeout' || fail === 'cancel') {
      port.onMessage.emit({ type: 'ready' })
      await turn()
      if (fail === 'commit timeout') b.timeout(4000)
      else port.onMessage.emit({ type: 'accepted' })
    }
    await turn()
    const expected = [['pause', 31]]
    if (fail === 'cancel') {
      expected.push(['cancel', 31])
      assert.deepEqual(port.messages.at(-1), { type: 'abort' })
    }
    expected.push(['resume', 31])
    assert.deepEqual(b.actions, expected, fail)
    assert.equal(item.paused, false, fail)
    assert.equal(b.timers.size, 0, fail)
  }
})

test('manual browser resume and pause, cancellation or a changed URL revoke the offer', async () => {
  for (const action of ['resume', 'cancel', 'redirect', 'danger', 'disable']) {
    const b = browser()
    const item = b.create()
    await turn()
    const [port] = b.ports
    if (action === 'resume') {
      b.downloads.onChanged.emit({ id: item.id, paused: { current: false } })
      b.downloads.onChanged.emit({ id: item.id, paused: { current: true } })
    }
    if (action === 'cancel') b.downloads.onChanged.emit({ id: item.id, state: { current: 'interrupted' } })
    if (action === 'redirect') item.finalUrl = 'https://example.org/other'
    if (action === 'danger') item.danger = 'uncommon'
    if (action === 'disable') b.storage.onChanged.emit({ enabled: { newValue: false } }, 'local')
    port.onMessage.emit({ type: 'ready' })
    await turn()
    const expected = [['pause', item.id]]
    if (!['resume', 'cancel'].includes(action)) expected.push(['resume', item.id])
    assert.deepEqual(b.actions, expected, action)
    assert.deepEqual(port.messages.map(m => m.type), ['offer', 'abort'])
  }
})

test('concurrent downloads are isolated and tolerate missing filename and byte count', async () => {
  const b = browser()
  b.create({ filename: '', totalBytes: -1, finalUrl: undefined })
  await turn()
  b.timeout(120)
  await turn()
  b.create({ id: 32 })
  await turn()
  const [a, second] = b.ports
  assert.deepEqual(a.messages[0], { type: 'offer', url: fixture.url, filename: '', total: 0, mime: 'application/zip' })
  a.onMessage.emit({ type: 'ready' })
  second.onMessage.emit({ type: 'fallback' })
  await turn()
  a.onMessage.emit({ type: 'accepted' })
  await turn()
  assert.deepEqual(b.actions, [['pause', 31], ['pause', 32], ['resume', 32], ['cancel', 31]])
})

test('waits briefly for filename determination, then rechecks before canceling', async () => {
  const b = browser()
  const item = b.create({ filename: '' })
  await turn()
  assert.equal(b.ports.length, 0)
  item.filename = '/Downloads/chosen-name.zip'
  b.timeout(120)
  await turn()
  const [port] = b.ports
  assert.equal(port.messages[0].filename, 'chosen-name.zip')
  port.onMessage.emit({ type: 'ready' })
  await turn()
  item.totalBytes += 1
  port.onMessage.emit({ type: 'accepted' })
  await turn()
  assert.deepEqual(port.messages.map(m => m.type), ['offer', 'commit', 'abort'])
  assert.deepEqual(b.actions, [['pause', 31], ['resume', 31]])
})

test('popup can check the installed app without creating a download', async () => {
  const b = browser()
  const pending = b.check()
  const [port] = b.ports
  assert.deepEqual(port.messages, [{ type: 'ping' }])
  port.onMessage.emit({ type: 'pong', version: '0.2.0' })
  assert.deepEqual(await pending, { connected: true, version: '0.2.0' })
  assert.equal(port.disconnected, true)
  const missing = b.check()
  b.timeout(12000)
  assert.deepEqual(await missing, { connected: false })
  assert.deepEqual(b.actions, [])
})

test('skip list checks both hosts and their subdomains without matching unrelated names or page referrers', async () => {
  const b = browser({ sites:['example.org','xn--bcher-kva.example'] })
  b.create()
  b.create({ id:32, url:'https://other.example/start', finalUrl:'https://FILES.Example.org./doc.pdf' })
  b.create({ id:33, finalUrl:'https://unrelated.example/redirect.zip' })
  b.create({ id:34, url:'https://bücher.example/start', finalUrl:undefined })
  b.create({ id:35, url:'https://notexample.org/start', finalUrl:'https://example.org.test/file.zip' })
  await turn()
  assert.deepEqual(b.actions,[['pause',35]])
  assert.equal(b.ports.length,1)
  b.ports[0].onMessage.emit({ type:'fallback' })
  await turn()
  assert.deepEqual(b.actions,[['pause',35],['resume',35]])
})

test('adding an exclusion during a handoff releases the matching browser transfer', async () => {
  const b = browser()
  b.create()
  b.create({ id:32, finalUrl:'https://files.example/archive.zip' })
  await turn()
  b.storage.onChanged.emit({ sites:{ newValue:['cdn.example.org'] } },'local')
  await turn()
  assert.deepEqual(b.ports[0].messages.map(m=>m.type),['offer','abort'])
  assert.equal(b.ports[1].disconnected, undefined)
  assert.deepEqual(b.actions,[['pause',31],['pause',32],['resume',31]])
})

test('explicit send is independent of automatic capture and waits for native acceptance', async () => {
  const b = browser({ enabled:false, sites:['example.org'] })
  const result = b.send(fixture.finalUrl)
  const [port] = b.ports
  assert.deepEqual(port.messages,[{type:'offer',url:'https://cdn.example.org/archive.zip',filename:'',total:0,mime:''}])
  assert.equal((await b.send(fixture.finalUrl)).ok,false)
  assert.equal(b.ports.length,1)
  port.onMessage.emit({type:'ready'})
  await turn()
  assert.deepEqual(port.messages[1],{type:'commit'})
  port.onMessage.emit({type:'accepted'})
  assert.equal((await result).ok,true)
  assert.equal(port.disconnected,true)
  assert.equal(b.timers.size,0)
  assert.deepEqual(b.actions,[])
})

test('manual requests reject malformed, active and private inputs, and never start a fallback download', async () => {
  const b = browser()
  for (const bad of [null,42,'', 'http:bad', 'file:///tmp/out', 'data:text/html,no', 'https://user:secret@files.example/doc.pdf',
    'https://files.example/installer.exe','https://example.org/'+'f'.repeat(16384)]) {
    assert.equal((await b.send(bad)).ok,false)
  }
  for (const sender of [{url:'https://example.org'}, {url:b.runtime.getURL('popup.html'),tab:{incognito:true}}]) {
    assert.equal(b.runtime.onMessage.emit({type:'send',url:fixture.url},sender,()=>assert.fail()),undefined)
  }
  assert.equal(b.ports.length,0)
  const denied = b.send(fixture.finalUrl)
  b.ports[0].onMessage.emit({type:'fallback'})
  assert.equal((await denied).ok,false)
  assert.deepEqual(b.ports[0].messages.map(m=>m.type),['offer','abort'])
  const uncertain = b.send(fixture.finalUrl)
  b.ports[1].onMessage.emit({type:'ready'})
  await turn()
  b.timeout(4000)
  assert.match((await uncertain).message,/confirm/)
  assert.deepEqual(b.actions,[])
  assert.equal(b.timers.size,0)
})

test('the context menu is limited to file links and shows a result without writing the link to the toolbar', async () => {
  const b = browser()
  b.runtime.onInstalled.emit()
  const menu = b.contextMenus.menu
  assert.deepEqual(menu.contexts,['link'])
  assert.deepEqual(menu.targetUrlPatterns,['https://*/*','http://*/*'])
  const info = {menuItemId:menu.id,linkUrl:'https://files.example/sunset.png?token=secret#fragment'}
  await b.contextMenus.onClicked.emit(info,{incognito:true})
  await b.contextMenus.onClicked.emit({...info,menuItemId:'other'},{})
  assert.equal(b.ports.length,0)
  const pending = b.contextMenus.onClicked.emit(info,{})
  await turn()
  const [port] = b.ports
  assert.equal(port.messages[0].url,'https://files.example/sunset.png?token=secret')
  port.onMessage.emit({type:'ready'})
  await turn()
  port.onMessage.emit({type:'accepted'})
  await pending
  assert.equal(b.action.text,'✓')
  assert.doesNotMatch(b.action.title,/files|secret/)
  await b.contextMenus.onClicked.emit({...info,linkUrl:'javascript:void(0)'},{})
  assert.equal(b.action.text,'!')
  assert.equal(b.ports.length,1)
  assert.deepEqual(b.actions,[])
})
