'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { loginPreference, appId, argument } = require('../desktop/startup.cjs')

function fakeWindows() {
  const calls = []
  const data = { openAtLogin: true, executableWillLaunchAtLogin: true }
  const exe = 'C:\\Users\\Marisol J\\AppData\\Local\\Programs\\Campfire\\Campfire.exe'
  const app = {
    isPackaged: true,
    getLoginItemSettings(target) {
      assert.deepEqual(target, { path: exe, args: ['--startup'] })
      return data
    },
    setLoginItemSettings(options) {
      calls.push(options)
      data.openAtLogin = options.openAtLogin
      data.executableWillLaunchAtLogin = options.enabled
    }
  }
  return { settings:loginPreference(app, 'win32', exe), calls, data, exe, app }
}

test('startup control reflects Windows disablement and never changes settings while reading', () => {
  const {settings, calls, data} = fakeWindows()
  assert.equal(settings.read(),true)
  data.executableWillLaunchAtLogin = false
  assert.equal(settings.read(),false)
  data.executableWillLaunchAtLogin = true
  data.launchItems = [{ scope:'user', name:appId, enabled:false }]
  assert.equal(settings.read(),false)
  assert.deepEqual(calls,[])
})

test('switch addresses the installed executable, passes the mini argument and checks the result', () => {
  const {settings,calls,exe,app} = fakeWindows()
  for (const value of [false,true]) {
    settings.write(value)
    assert.deepEqual(calls.at(-1),{ name:appId, args:[argument], path:exe, openAtLogin:value, enabled:value })
    assert.equal(settings.read(),value)
  }
  assert.throws(() => settings.write('false'))
  app.setLoginItemSettings = () => {}
  assert.throws(() => settings.write(false),/could not apply/)
})

test('dev and non-Windows builds do not modify startup', () => {
  for (const [isPackaged, os] of [[false,'win32'], [true,'linux'], [true,'darwin']]) {
    const settings = loginPreference({isPackaged},os)
    assert.equal(settings.read(),null)
    assert.throws(() => settings.write(true))
  }
})

test('installer and app share the launch command and value name with uninstall cleanup', () => {
  const installer = fs.readFileSync(path.join(__dirname,'../build/installer.nsh'),'utf8')
  assert.ok(installer.includes('!define CAMPFIRE_RUN_NAME "' + appId + '"'))
  assert.ok(installer.includes('"$appExe" ' + argument))
  assert.match(installer,/DeleteRegValue HKCU/)
  assert.match(installer,/oldCampfirePath/)
})
