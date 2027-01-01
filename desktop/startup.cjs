'use strict'

// Match the installer command. Changing startup is only supported for packaged Windows builds.
const appId = 'app.campfire.downloads'
const argument = '--startup'
function loginPreference(app, platform = process.platform, exe = process.execPath) {
  const available = platform === 'win32' && app.isPackaged
  const target = { path: exe, args: [argument] }
  function read() {
    if (!available) return null
    const settings = app.getLoginItemSettings(target)
    const mine = settings.launchItems?.find(item => item.scope === 'user' && item.name === appId)
    return Boolean(settings.openAtLogin && (mine?.enabled ?? settings.executableWillLaunchAtLogin))
  }
  function write(enabled) {
    if (!available || typeof enabled !== 'boolean') throw new Error('Startup is available in the Windows app.')
    app.setLoginItemSettings({ ...target, name: appId, openAtLogin: enabled, enabled })
    if (read() !== enabled) throw new Error('Windows could not apply this setting. Check Startup apps in Windows Settings.')
  }
  return { read, write }
}
module.exports = { loginPreference, appId, argument }
