'use strict';

const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

async function run() {
  const home = await fs.mkdtemp(path.join(os.tmpdir(),'campfire-first-run-'));
  const profile = path.join(home,'profile');
  const executablePath = process.env.INSTALLED_APP;
  let app, page;
  const errors = [];
  async function launch() {
    const args = ['--user-data-dir=' + profile];
    if (!executablePath) args.push(path.resolve(__dirname,'..'));
    if (process.env.CAMPFIRE_TEST_NO_SANDBOX) args.unshift('--no-sandbox');
    app = await electron.launch({args, executablePath, env:{...process.env, HOME:home}});
    page = await app.firstWindow();
    page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(e.message));
    await page.waitForSelector('body.desktop');
    await page.waitForFunction(() => document.querySelector('#installed').textContent.startsWith('Campfire v'));
    assert.equal((await app.evaluate(({app})=>app.getPath('userData'))).toLowerCase(),profile.toLowerCase());
  }
  async function quit() {
    const closed = app.waitForEvent('close',{timeout:30000});
    await page.click('.windows [data-action=close]').catch(error=>{if(!page.isClosed()) throw error;});
    await closed;
    app = null;
  }
  try {
    await launch();
    if (executablePath && process.platform === 'win32') {
      await page.waitForSelector('#welcome[open]');
      await page.click('#welcomeNext');
      await page.click('#welcomeBrowser');
      await page.waitForSelector('#browserSetup[open]');
      await page.click('#browserSetup .primary');
      await page.click('#welcomeBack');
      await page.click('#welcomeNext');
      await page.click('#welcomeFinish');
      await page.locator('#welcome').waitFor({state:'hidden'});
    }
    await page.click('#settings');
    assert.equal(await page.isChecked('#notificationsSetting'),false);
    await page.check('#notificationsSetting');
    await page.waitForSelector('#notificationsSetting:enabled');
    for (const theme of ['light','dark','system','light']) {
      const selector = '[name=theme][value='+theme+']';
      await page.click(selector);
      await page.waitForFunction(mode => {
        const input = document.querySelector('[name=theme]:checked');
        return input && !input.disabled && input.value === mode &&
          document.documentElement.dataset.theme === (mode === 'system' ?
            (matchMedia('(prefers-color-scheme:light)').matches ? 'light' : 'dark') : mode);
      },theme);
    }
    await page.click('#preferences .primary');
    await quit();
    await fs.access(path.join(profile, 'campfire.sqlite'));
    const saved = JSON.parse(await fs.readFile(path.join(profile,'campfire.json'),'utf8'));
    assert.equal(saved.theme,'light');
    assert.equal(saved.notifications,true);
    if (executablePath && process.platform === 'win32') assert.equal(saved.setupComplete,true);
    await launch();
    assert.equal(await page.isVisible('#welcome'),false);
    await page.click('#settings');
    assert.equal(await page.isChecked('#notificationsSetting'),true);
    assert.equal(await page.isChecked('[name=theme][value=light]'),true);
    assert.equal(await page.getAttribute('html','data-theme'),'light');
    await page.click('#preferences .primary');
    await quit();
    assert.deepEqual(errors,[]);
    console.log('Fresh profile, appearance, alerts and second launch verified.');
  } finally {
    if(app) await app.evaluate(({app})=>app.exit()).catch(()=>{});
    await fs.rm(home,{force:true,recursive:true,maxRetries:6});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
