'use strict'

// Run on Windows after building the bridge. Use an isolated profile and a fake
// download manager with the production app's pipe server. No browser, registry
// changes, real downloads or installed Campfire are needed.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { spawn, spawnSync } = require('node:child_process')
const { once } = require('node:events')
const path = require('node:path')
const os = require('node:os')
const { listenBrowser, encode } = require('../desktop/browser.cjs')
const [origin] = require('../build/native-host.json').allowed_origins

test('Windows native host accepts only Campfire and relays the complete handoff', {
  skip: process.platform !== 'win32', timeout: 15_000
}, async t => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'Campfire bridge '))
  const profile = path.join(home, 'Campfire')
  const binary = path.join(profile, 'CampfireBridge.exe')
  await fs.mkdir(profile)
  t.after(() => fs.rm(home, { recursive: true, force: true, maxRetries: 5 }))
  await fs.copyFile(path.resolve(process.argv[2] || path.join(__dirname, '../build/generated/CampfireBridge.exe')), binary)

  let offer, accepted = 0
  const server = await listenBrowser(profile, {
    version: 'test',
    canAccept: () => true,
    prepareFolder: async () => {},
    manager: {
      async prepareBrowser(request) {
        offer = request
        return { commit: () => 'test-id', abort: async () => {} }
      },
      cancel: () => assert.fail('unexpected cancellation')
    },
    onAccepted: () => { accepted++ }
  })
  t.after(() => server.close())

  const options = { env: { ...process.env, APPDATA: home }, windowsHide: true }
  const denied = spawnSync(binary, ['chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/'], {
    ...options, timeout: 3000
  })
  assert.equal(denied.status, 1, denied.error?.message)
  assert.equal(denied.stdout.length, 0)

  const child = spawn(binary, [origin, '--parent-window=0'], options)
  t.after(() => child.kill())
  const closed = once(child, 'close')
  const stream = child.stdout[Symbol.asyncIterator]()
  async function expectFrame(message) {
    const expected = encode(message)
    let result = Buffer.alloc(0)
    while (result.length < expected.length) {
      const { done, value } = await stream.next()
      assert.equal(done, false, 'native host closed early')
      result = Buffer.concat([result, value])
    }
    assert.deepEqual(result, expected)
  }

  const request = { url: 'https://example.com/sample', filename: 'Forest 🪵.zip', mime: 'application/zip', total: 42 }
  const first = encode({ type: 'offer', ...request })
  child.stdin.write(first.subarray(0, 2))
  child.stdin.write(first.subarray(2))
  await expectFrame({ type: 'ready' })
  assert.deepEqual(offer, request)
  child.stdin.write(encode({ type: 'commit' }))
  await expectFrame({ type: 'accepted' })
  assert.equal(accepted, 1)
  child.stdin.end()
  assert.deepEqual(await closed, [0, null])
})
