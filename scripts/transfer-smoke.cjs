'use strict'
const { _electron: electron } = require('playwright-core')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { randomBytes } = require('node:crypto')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')

async function run() {
  const executablePath = process.env.INSTALLED_APP
  assert.ok(executablePath && path.isAbsolute(executablePath), 'Set INSTALLED_APP to the installed Campfire executable')
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'Campfire v3 test '))
  const profile = path.join(root, 'profile')
  const folder = path.join(root, 'saved files')
  const history = path.join(profile, 'campfire.json')
  await fs.mkdir(profile)
  await fs.mkdir(folder)
  await fs.writeFile(history, JSON.stringify({ folder, automatic: false, items: [], marshmallows: 0 }))
  const oak = randomBytes(8 * 1024 * 1024)
  const pine = Buffer.from('Queued download with a transient failure.')
  const tag = '"oak-v3"'
  const requests = []
  let attempts = 0, inFlight = 0, peak = 0, restarted = false
  const server = http.createServer((req, res) => {
    if (req.url === '/pine.txt') {
      if (++attempts === 1) return res.writeHead(503, { 'Retry-After': '1' }).end()
      return res.end(pine)
    }
    if (req.url !== '/oak.zip') return res.writeHead(404).end()
    const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '')
    const start = range ? Number(range[1]) : 0
    const end = range ? Number(range[2]) + 1 : oak.length
    const headers = { 'Content-Length':end-start, 'Accept-Ranges':'bytes', ETag:tag, 'Content-Type':'application/zip' }
    if (range) {
      if (req.headers['if-range'] !== tag || end > oak.length || end <= start) return res.writeHead(416).end()
      headers['Content-Range'] = 'bytes ' + start + '-' + (end-1) + '/' + oak.length
      requests.push({ restarted, start, end })
      console.log('Validated range', start, end-1, restarted ? 'after restart' : 'before restart')
    }
    peak = Math.max(peak, ++inFlight)
    res.writeHead(range ? 206 : 200, headers)
    let offset = start
    const interval = setInterval(() => {
      if (res.writableNeedDrain) return
      const next = Math.min(offset + 32768, end)
      res.write(oak.subarray(offset, next))
      offset = next
      if (offset === end) { clearInterval(interval); res.end() }
    }, 30)
    res.on('close', () => { clearInterval(interval); inFlight-- })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + server.address().port + '/'
  let app, page
  async function launch() {
    app = await electron.launch({ executablePath, args:['--user-data-dir='+profile], timeout:60000 })
    page = await app.firstWindow({ timeout:45000 })
    page.setDefaultTimeout(30000)
    page.on('pageerror', e => console.error('Renderer error', e.message))
    await page.waitForSelector('body.desktop #transferQuick')
    assert.equal(await app.evaluate(({app}) => app.getPath('userData').toLowerCase()), profile.toLowerCase())
    assert.equal(await page.textContent('#installed'), 'Campfire v'+require('../package.json').version)
    await app.evaluate(({dialog}) => {
      dialog.showMessageBox = async (_win, options) => ({ response: options.buttons[1] === 'Save and quit' ? 1 : 0 })
    })
  }
  async function add(name) {
    await page.click('#new')
    await page.fill('#link', base + name)
    await page.click('#add button[type=submit]')
    await page.locator('#add').waitFor({ state:'hidden' })
  }
  const row = name => page.locator('.item').filter({ hasText:name })
  const save = async () => {
    await page.click('#transfers [type=submit]')
    await page.locator('#transfers').waitFor({ state:'hidden' })
  }
  try {
    await launch()
    await page.click('#transferQuick')
    await page.selectOption('#concurrent', '1')
    await page.locator('#transfers [value="2"][name=connections]').check()
    await page.fill('#speedLimit', '512')
    await page.selectOption('#retries', '1')
    if (process.platform === 'win32') {
      assert.equal(await page.isChecked('#browserResume'),false)
      await page.check('#browserResume')
    }
    await save()
    const began = performance.now()
    await add('oak.zip')
    await row('oak.zip').getByText('2 connections').waitFor()
    await add('pine.txt')
    await row('pine.txt').getByText(/Queued/).waitFor()
    await page.waitForFunction(() => Number(document.querySelector('.item.downloading .track')?.getAttribute('aria-valuenow')) >= 6)
    assert.equal(attempts, 0, 'Queued file opened too early')
    assert.ok(peak >= 2, 'Expected overlapping HTTP connections')
    await row('oak.zip').locator('[data-action=pause]').click()
    await row('oak.zip').getByText('Paused').waitFor()
    const elapsed = performance.now() - began
    await row('pine.txt').getByText('Completed').waitFor()
    assert.equal(attempts, 2)
    assert.equal(await page.textContent('#earned'), '1')
    const closed = app.waitForEvent('close', { timeout:30000 })
    await page.locator('.windows [data-action=close]').click().catch(error => { if (!page.isClosed()) throw error })
    await closed
    app = null
    const saved = JSON.parse(await fs.readFile(history, 'utf8'))
    const paused = saved.items.find(item => item.name === 'oak.zip')
    assert.equal(paused.status, 'paused')
    assert.ok(paused.received > 0 && paused.received < oak.length && paused.received <= elapsed * 512 * 1.2)
    const offsets = paused.partial.saved.parts.filter(part => part.next > part.start && part.next < part.end).map(part => part.next)
    assert.ok(offsets.length > 0)
    console.log('Parallel download, queue, retry and speed cap passed. Saved', paused.received, 'bytes at offsets', offsets)
    restarted = true
    await launch()
    await row('oak.zip').getByText('Paused').waitFor()
    await page.click('#transferQuick')
    assert.deepEqual(await page.evaluate(() => ['#concurrent','[name=connections]:checked','#speedLimit','#retries'].map(s => document.querySelector(s).value)), ['1','2','512','1'])
    if (process.platform === 'win32') {
      assert.equal(await page.isChecked('#browserResume'),true)
      assert.equal(await app.evaluate(({safeStorage}) => safeStorage.decryptString(safeStorage.encryptString('test link'))), 'test link')
    }
    await page.fill('#speedLimit','2048')
    await save()
    await row('oak.zip').locator('[data-action=resume]').click()
    await row('oak.zip').getByText('Completed').waitFor({ timeout:90000 })
    for (const offset of offsets) assert.ok(requests.some(r => r.restarted && r.start === offset), 'Did not resume at '+offset)
    assert.equal(await page.textContent('#earned'), '2')
    assert.ok((await fs.readFile(path.join(folder,'oak.zip'))).equals(oak))
    assert.deepEqual(await fs.readFile(path.join(folder,'pine.txt')), pine)
    await app.close()
    app = null
    assert.deepEqual((await fs.readdir(folder)).sort(), ['oak.zip','pine.txt'])
    assert.equal(JSON.parse(await fs.readFile(history,'utf8')).marshmallows, 2)
    console.log('Windows resume verified against saved offsets, exact file bytes, persisted preferences, cleanup and two rewards.')
  } catch (error) {
    if (page && !page.isClosed()) console.error((await page.locator('body').innerText().catch(()=>'')).slice(-700))
    throw error
  } finally {
    if (app) await app.evaluate(({app}) => app.exit()).catch(()=>{})
    server.closeAllConnections()
    server.close()
    await fs.rm(root,{recursive:true,force:true,maxRetries:8})
  }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
