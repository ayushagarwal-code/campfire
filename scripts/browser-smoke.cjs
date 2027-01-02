'use strict'

// Run on a disposable Windows test account after installing the app and
// Playwright's Chrome for Testing. All test HTTP traffic uses a loopback server.
// The real extension and installed native helper communicate with the app's
// pipe server. Only the endpoint for the test file is substituted.
const { chromium } = require('playwright-core')
const { listenBrowser } = require('../desktop/browser.cjs')
const { createManager } = require('../desktop/downloads.cjs')
const fs = require('node:fs/promises')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { setTimeout: sleep } = require('node:timers/promises')
const [origin] = require('../build/native-host.json').allowed_origins
const { version } = require('../package.json')

async function run() {
  if (process.platform !== 'win32' || !process.env.INSTALLED_APP) throw new Error('Set INSTALLED_APP to the Windows Campfire.exe path on a clean test account.')
  const ext = path.join(path.dirname(process.env.INSTALLED_APP),'resources','extension')
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'cf-browser-'))
  const profile = path.join(root,'Campfire')
  const files = path.join(root,'files')
  await fs.mkdir(profile)
  await fs.mkdir(files)
  const payload = Buffer.alloc(512 * 1024, 42)
  const offers = []
  // Playwright may assign an opaque download GUID in place of the server name.
  let selectedName
  const server = http.createServer((req,res) => {
    if (req.url === '/') {
      res.writeHead(200,{'Content-type':'text/html'})
      return res.end('<a id="a" href="/test.zip">Direct file</a><a id="b" href="/account.zip">Account file</a>' +
        '<a id="c" href="/off.zip">Disabled</a><a id="d" href="/excluded.zip">Excluded</a>')
    }
    if (!['/test.zip','/account.zip','/off.zip','/excluded.zip','/manual.zip'].includes(req.url)) return res.writeHead(404).end()
    if (req.url === '/account.zip' && req.headers['user-agent'].startsWith('Campfire/')) return res.writeHead(403).end()
    res.writeHead(200, {'Content-type':'application/zip','Content-Length':payload.length,'Content-Disposition':'attachment; filename="' + req.url.slice(1) + '"'})
    let offset = 0
    const clock = setInterval(() => {
      res.write(payload.subarray(offset, offset + 8192))
      offset += 8192
      if (offset === payload.length) res.end()
    }, 50)
    res.on('close', () => clearInterval(clock))
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const url = 'http://127.0.0.1:' + server.address().port
  const manager = createManager({
    getDirectory: () => files,
    browserRequest: (u,{lookup,...options},cb) => http.get(url + u.pathname,options,cb)
  })
  const listener = await listenBrowser(profile,{
    manager: {
      prepareBrowser(data,opts) {
        assert.equal(new URL(data.url).origin,url)
        offers.push(new URL(data.url).pathname)
        if (offers.length === 1) {
          selectedName = data.filename || 'test.zip'
          assert.match(selectedName, /^(?:test\.zip|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i)
        }
        console.log('Test offer',offers.at(-1),data.filename,data.mime,data.total)
        return manager.prepareBrowser({...data,url:'http://files.example'+offers.at(-1)},opts)
      },
      cancel: manager.cancel
    },
    canAccept: () => true, prepareFolder: async () => {}, version
  })
  let context
  try {
    context = await chromium.launchPersistentContext(path.join(root,'profile'),{
      headless: true, channel:'chromium', env:{...process.env,APPDATA:root},
      args:['--load-extension='+ext,'--disable-extensions-except='+ext],
      acceptDownloads:true
    })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    await page.goto(origin+'popup.html')
    await page.click('#check')
    await page.waitForFunction(() => !document.querySelector('#check').disabled)
    const status = await page.locator('#status').innerText()
    console.log(status)
    assert.match(status,/Connected/)
    const web = await context.newPage()
    await web.goto(url)
    let completedInBrowser = 0
    for (const link of ['a','b','d','c']) {
      if (link === 'd') {
        await page.click('summary')
        await page.fill('#sites','https://files.example/link?token=private')
        await page.click('#save')
        await page.locator('#domainStatus[data-ok=false]').waitFor()
        assert.equal(await page.evaluate(async () => (await chrome.storage.local.get('sites')).sites), undefined)
        await page.fill('#sites','127.0.0.1\nBücher.EXAMPLE.\n127.0.0.1')
        await page.click('#save')
        await page.locator('#domainStatus[data-ok=true]').waitFor()
        assert.deepEqual(await page.evaluate(async () => (await chrome.storage.local.get('sites')).sites), ['127.0.0.1','xn--bcher-kva.example'])
      }
      if (link === 'c') {
        await page.fill('#sites','')
        await page.click('#save')
        await page.locator('#domainStatus[data-ok=true]').waitFor()
        assert.deepEqual(await page.evaluate(async () => (await chrome.storage.local.get('sites')).sites), [])
        await page.click('summary')
        await page.uncheck('#enabled')
        await page.waitForFunction(()=>!document.querySelector('#enabled').disabled)
      }
      const dl = link === 'a' ? null : web.waitForEvent('download',{timeout:10000})
      await web.locator('#'+link).click()
      if (dl) {
        completedInBrowser++
        const download = await dl
        assert.equal(await download.failure(), null)
        assert.deepEqual(await fs.readFile(await download.path()),payload)
      } else {
        for (let n=0; n<100 && manager.list()[0]?.status!=='completed'; n++) await sleep(100)
      }
      const rows = await page.evaluate(async () => (await chrome.downloads.search({})).map(d=>[d.state,d.paused,d.danger,d.mime,d.totalBytes,d.error]))
      console.log('Browser transfers', rows)
      assert.equal(manager.list().length,1)
      assert.equal(manager.list()[0].status,'completed')
      assert.equal(manager.list()[0].name,selectedName)
      assert.deepEqual(await fs.readFile(path.join(files,selectedName)),payload)
      assert.equal(rows.filter(row => row[0] === 'complete').length, completedInBrowser)
    }
    assert.deepEqual(offers,['/test.zip','/account.zip'])
    assert.deepEqual(await fs.readdir(files),[selectedName])
    // An explicit link uses the same validation with capture switched off.
    await page.fill('#link',url+'/account.zip')
    await page.click('#send')
    await page.locator('#status[data-ok=false]').waitFor()
    assert.equal(manager.list().length,1)
    await page.fill('#link',url+'/manual.zip#fragment')
    await page.click('#send')
    await page.locator('#status[data-ok=true]').waitFor()
    assert.equal(await page.inputValue('#link'),'')
    assert.deepEqual(offers,['/test.zip','/account.zip','/account.zip','/manual.zip'])
    for (let n=0; n<100 && manager.list().filter(i=>i.status==='completed').length<2; n++) await sleep(100)
    assert.deepEqual(await fs.readFile(path.join(files,'manual.zip')),payload)
    assert.equal(manager.list().length,2)
    assert.equal(await page.evaluate(async () => (await chrome.downloads.search({})).length),4)
    console.log('Chrome manual send and capture verified. Protected, excluded and disabled downloads stayed in Chromium.')
  } finally {
    await context?.close()
    listener.close()
    await manager.shutdown()
    server.close()
    await fs.rm(root,{recursive:true,force:true,maxRetries:5})
  }
}

run().catch(error=>{console.error(error); process.exitCode=1})
