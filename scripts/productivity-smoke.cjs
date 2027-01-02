'use strict'

// Run from source, or set INSTALLED_APP on a disposable Windows account.
// All requests stay on loopback. Each launch uses the same temporary profile.
const { _electron: electron } = require('playwright-core')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: sleep } = require('node:timers/promises')
const { version } = require('../package.json')

function future(days) {
  const date = new Date()
  date.setDate(date.getDate() + days)
  date.setHours(12,15,0,0)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0,16)
}

async function checkTray(app, page) {
  async function hideAndRestore(button) {
    await page.click(button)
    const visible = () => app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].isVisible())
    for (let n=0; n<60 && await visible(); n++) await sleep(50)
    assert.equal(await visible(),false,button + ' did not hide the window')
    await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].show())
    assert.equal(await visible(),true)
  }
  await hideAndRestore('#hideTray')
  for (const enabled of [true,false]) {
    await page.click('#settings')
    assert.equal(await page.isChecked('#traySetting'),!enabled)
    await page.setChecked('#traySetting',enabled)
    await page.locator('#traySetting:enabled').waitFor()
    assert.equal(await page.isChecked('#traySetting'),enabled)
    await page.click('#preferences .primary')
    if (enabled) await hideAndRestore('.windows [data-action=close]')
  }
  console.log('Tray button and opt-in close-to-tray both hid the running window. Restored and opted back out.')
}

async function run() {
  const executablePath = process.env.INSTALLED_APP
  const windows = process.platform === 'win32' && !!executablePath
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'Campfire productivity '))
  const profile = path.join(root,'profile')
  const folder = path.join(root,'saved files')
  const history = path.join(profile,'campfire.json')
  const read = async () => JSON.parse(await fs.readFile(history,'utf8'))
  const errors = []
  const requests = []
  const payload = name => Buffer.from('Campfire fixture for ' + name)
  const server = http.createServer((req,res) => {
    requests.push(req.url)
    const bytes = payload(req.url)
    const headers = { 'Content-Length':bytes.length }
    if (req.url === '/report.bin') headers['Content-Disposition'] = 'attachment; filename="Morning.pdf"'
    res.writeHead(200,headers)
    if (req.url === '/hold.zip') {
      res.write(bytes.subarray(0,1))
      finish = () => res.end(bytes.subarray(1))
    } else res.end(bytes)
  })
  let app, page, finish
  const row = name => page.locator('article.item').filter({hasText:name})
  const waitCount = (selector,count) => page.waitForFunction(
    ([s,n])=>document.querySelectorAll(s).length===n,[selector,count])
  const submit = async () => {
    await page.click('#add button[type=submit]')
    await page.locator('#add').waitFor({state:'hidden'})
  }
  async function launch() {
    const args = ['--user-data-dir='+profile]
    if (!executablePath) {
      args.push(path.resolve(__dirname,'..'))
      if (process.env.CAMPFIRE_TEST_NO_SANDBOX) args.unshift('--no-sandbox')
    }
    app = await electron.launch({executablePath,args,timeout:60000})
    page = await app.firstWindow({timeout:45000})
    page.setDefaultTimeout(20000)
    page.on('pageerror', e=>errors.push(e.stack || e.message))
    await page.waitForFunction(expected=>document.querySelector('#installed')?.textContent===expected,'Campfire v'+version)
    const actual = await app.evaluate(({app})=>app.getPath('userData'))
    assert.equal(path.relative(actual,profile),'')
    if (windows) assert.equal(await page.isVisible('#hideTray'),true)
  }
  async function quit() {
    const closed = app.waitForEvent('close',{timeout:30000})
    await page.click('.windows [data-action=close]').catch(error=>{ if (!page.isClosed()) throw error })
    await closed
    app = null
  }
  try {
    await fs.mkdir(profile)
    await fs.mkdir(folder)
    await fs.writeFile(history,JSON.stringify({
      folder,automatic:false,limits:{concurrent:1},items:[],marshmallows:0
    }))
    await new Promise((resolve,reject) => server.once('error',reject).listen(0,'127.0.0.1',resolve))
    const url = 'http://127.0.0.1:'+server.address().port
    const scheduled = url+'/night.png'
    const edited = future(3)
    await launch()
    if (windows) await checkTray(app,page)
    await page.click('#settings')
    assert.equal(await page.isChecked('#organize'),false)
    await page.check('#organize')
    await page.locator('#organize:enabled').waitFor()
    await page.click('#preferences .primary')
    await page.click('#new')
    assert.equal(await page.isVisible('#categoryHint'),true)
    await page.fill('#link',scheduled)
    await page.check('#scheduleLater')
    await page.fill('#startAt','2001-01-01T00:00')
    await page.click('#add button[type=submit]')
    assert.match(await page.innerText('#addError'),/future/)
    await page.fill('#startAt',future(2))
    await submit()
    await page.click('[data-tab=scheduled]')
    await row('night.png').locator('[data-action=reschedule]').click()
    await page.fill('#startAt',edited)
    await submit()
    await quit()
    const saved = await read()
    assert.equal(saved.organize,true)
    assert.equal(saved.closeToTray,false)
    assert.equal(saved.items.length,1)
    assert.equal(saved.items[0].status,'scheduled')
    assert.equal(saved.items[0].startAt,Date.parse(edited))
    assert.deepEqual(requests,[])
    await launch()
    await row('night.png').locator('.scheduledTime').waitFor()
    await page.click('#new')
    await page.fill('#link',scheduled+'#duplicate')
    await page.locator('#duplicateRow').waitFor()
    assert.equal(await page.isChecked('#allowDuplicates'),false)
    await page.click('#add button[type=submit]')
    await page.locator('#addError:not(:empty)').waitFor()
    assert.match(await page.innerText('#addError'),/already active/)
    assert.deepEqual(requests,[])
    console.log('Schedule preserved after editing and restarting. Invalid dates and active duplicates stopped before transfer.')

    // Combine pasted links and a UTF-8 import. The repeated link and previously
    // scheduled link must not open a second request.
    await page.fill('#link',url+'/hold.zip\n'+scheduled)
    const file = [url+'/meadow.png',url+'/report.bin',url+'/hold.zip#again'].join('\r\n')
    await page.setInputFiles('#importFile',{name:'batch.txt',mimeType:'text/plain',buffer:Buffer.from(file)})
    await page.locator('#duplicateRow').waitFor()
    await page.waitForFunction(()=>document.querySelector('#linkSummary').textContent.includes('repeat skipped'))
    await submit()
    await waitCount('.item.queued',2)
    await row('report.bin').locator('[data-action=prioritize]').click()
    await row('report.bin').getByText('Queued #1').waitFor()
    for (let n=0; n<80 && !finish; n++) await sleep(50)
    assert.equal(typeof finish,'function')
    await page.click('#pauseAll')
    await waitCount('.item.paused',3)
    assert.deepEqual(requests,['/hold.zip'])
    await page.click('#resumeAll')
    await row('report.bin').getByText('Queued #1').waitFor()
    finish()
    await waitCount('.item.completed',3)
    assert.deepEqual(requests,['/hold.zip','/report.bin','/meadow.png'])
    await page.click('[data-tab=scheduled]')
    await row('night.png').locator('[data-action=startNow]').click()
    await waitCount('.item.completed',4)
    assert.deepEqual(requests,['/hold.zip','/report.bin','/meadow.png','/night.png'])
    console.log('Batch, import, duplicate filtering, pause all, resume all, queue priority and Start now verified.')

    assert.match(await row('Morning.pdf').locator('.meta').innerText(),/Documents/)
    assert.match(await row('night.png').locator('.meta').innerText(),/Images/)
    await page.keyboard.press('Control+f')
    await page.fill('#search','MORNING')
    await waitCount('.item',1)
    await row('Morning.pdf').waitFor()
    await page.selectOption('#kind','Images')
    await page.locator('#empty h2').waitFor()
    assert.equal(await page.textContent('#empty h2'),'No matches')
    await page.fill('#search','')
    await waitCount('.item',2)
    assert.deepEqual((await page.locator('.item .name').allTextContents()).sort(),['meadow.png','night.png'])
    await page.click('#endSearch')
    await waitCount('.item',4)
    await quit()
    for (const [file,name] of [
      ['Archives/hold.zip','/hold.zip'],['Documents/Morning.pdf','/report.bin'],
      ['Images/meadow.png','/meadow.png'],['Images/night.png','/night.png']
    ]) assert.deepEqual(await fs.readFile(path.join(folder,file)),payload(name))
    assert.deepEqual((await fs.readdir(folder)).sort(),['Archives','Documents','Images'])
    const final = await read()
    assert.equal(final.marshmallows,4)
    assert.equal(final.items.length,4)
    assert.ok(final.items.every(i=>i.status==='completed' && i.organize && !i.url))
    await launch()
    await page.click('#rewards')
    await page.click('[data-visitor=fox]')
    assert.equal(await page.textContent('#balance'),'4')
    await page.click('[data-visitor=bunny]')
    await page.waitForFunction(()=>document.querySelector('#balance').textContent==='1')
    await page.click('[data-sky=snow]')
    await page.locator('[data-sky=snow][aria-pressed=true]').waitFor()
    await page.click('[data-section=awards]')
    assert.equal(await page.locator('.badgeRow.unlocked').count(),1)
    await page.click('[data-section=stats]')
    assert.equal(await page.locator('#statGrid b').first().textContent(),'4')
    await page.click('#collection .primary')
    await quit()
    const campSave=await read()
    assert.equal(campSave.marshmallows,1)
    assert.equal(campSave.camp.weather,'snow')
    assert.equal(campSave.camp.companion,'bunny')
    assert.equal(campSave.camp.stats.organized,4)
    assert.equal(campSave.camp.stats.files,4)
    console.log('Shop, balance, achievements, statistics, snow and companion persistence verified.')
    assert.deepEqual(errors,[])
    console.log('Search, file types, organized destinations, exact bytes, clean history and four rewards verified.')
  } catch (error) {
    if (page && !page.isClosed()) console.error((await page.locator('body').innerText().catch(()=>'')).slice(-700))
    console.error('Requests',requests,'Renderer errors',errors)
    throw error
  } finally {
    if (app) await app.evaluate(({app})=>app.exit()).catch(()=>{})
    server.closeAllConnections()
    server.close()
    await fs.rm(root,{recursive:true,force:true,maxRetries:8})
  }
}
run().catch(error=>{console.error(error);process.exitCode=1})
