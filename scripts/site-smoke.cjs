'use strict'

// Exercise the compiled site with a local, isolated Electron renderer.
// Run node scripts/build-site.cjs first. Set SHOTS for optional captures.
const { _electron } = require('playwright-core')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const {pathToFileURL} = require('node:url')
const { version } = require('../package.json')

async function smoke(){
  const root = path.resolve(__dirname, '../dist/site')
  const entry = pathToFileURL(path.join(root,'index.html')).href
  await fs.access(path.join(root,'index.html'))
  const profile = await fs.mkdtemp(path.join(os.tmpdir(),'campfire-site-'))
  const harness = path.join(profile,'fixture.cjs')
  let app
  try {
    await fs.writeFile(harness, `
      const {app,BrowserWindow} = require('electron')
      app.whenReady().then(() => {
        const win = new BrowserWindow({show:false,frame:false,width:1280,height:900,
          webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}})
        win.loadURL('about:blank')
      })
    `)
    const args=['--user-data-dir='+profile,harness]
    if (process.env.CAMPFIRE_TEST_NO_SANDBOX) args.unshift('--no-sandbox')
    app = await _electron.launch({args, env:{...process.env,HOME:profile}})
    const page = await app.firstWindow()
    const errors = []
    page.on('pageerror', err=>errors.push(err.message))
    page.on('requestfailed', req=>errors.push(req.url()))
    page.on('request', req=>{if (/^https?:/.test(req.url())) errors.push('Unexpected network request')})
    page.setDefaultTimeout(6500)
    await page.goto(entry)
    await page.locator('#motion').waitFor()
    assert.ok((await page.locator('.version').innerText()).includes('v'+version))
    assert.equal(await page.locator('.primary').getAttribute('href'),'https://github.com/ayushagarwal-code/campfire/releases/latest/download/Campfire-Setup-x64.exe')
    for (const size of [[1440,900],[1280,720],[768,1024],[390,844],[320,640]]) {
      const [width,height]=size
      await page.setViewportSize({width,height})
      await page.evaluate(()=>document.fonts.ready)
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth))
      const button = await page.locator('.primary').boundingBox()
      assert.ok(button.y + button.height < height && button.x > 0 && button.x + button.width < width)
      assert.ok(await page.evaluate(()=>[...document.images].every(img=>img.complete&&img.naturalWidth)))
      if(process.env.SHOTS){
        await fs.mkdir(process.env.SHOTS,{recursive:true})
        await page.screenshot({path:path.join(process.env.SHOTS,'site-'+width+'.png'),fullPage:true})
      }
    }
    await page.setViewportSize({width:1280,height:900})
    await page.click('[data-sky=snow]')
    assert.equal(await page.getAttribute('[data-sky=snow]','aria-pressed'),'true')
    await page.click('#motion')
    await page.click('#try')
    const demo = page.frameLocator('iframe')
    await demo.locator('.item.downloading').first().waitFor()
    await demo.locator('.item.downloading [data-action=pause]').first().click()
    await demo.locator('.item.paused [data-action=resume]').first().waitFor()
    await demo.locator('#new').click()
    await demo.locator('#example').click()
    await demo.locator('#add [type=submit]').click()
    await demo.getByText('Pine-trail.zip',{exact:true}).waitFor()
    await page.click('#dismiss')
    assert.equal(await page.locator('dialog').isVisible(),false)
    await page.locator('summary').first().click()
    assert.equal(await page.locator('details[open]').count(),1)
    assert.deepEqual(errors,[])
    console.log('Verified Windows link, five viewport sizes, sky, sample transfers, FAQ and zero off-site requests.')
  } finally {
    if (app) await app.close()
    await fs.rm(profile,{recursive:true,force:true,maxRetries:5})
  }
}
smoke().catch(error=>{console.error(error);process.exitCode=1})
