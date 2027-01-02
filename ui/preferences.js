// The main process owns settings. The system theme follows Windows as it changes.
const $ = selector => document.querySelector(selector)

export function setupPreferences(invoke) {
  const systemLight = matchMedia('(prefers-color-scheme: light)')
  const themes = Array.from(document.querySelectorAll('[name=theme]'))
  const welcome = $('#welcome')
  const browser = $('#browserSetup')
  const switches = {
    notifications: [$('#notificationsSetting'), $('#welcomeNotifications')],
    startup: [$('#startupSetting'), $('#welcomeStartup')],
    automatic: [$('#automatic')],
    organize: [$('#organize')],
    closeToTray: [$('#traySetting')]
  }
  let state, closing = false, copyTimer, changingTheme = false

  function updateTheme(mode) {
    const theme = mode === 'system' ? (systemLight.matches ? 'light' : 'dark') : mode
    if (document.documentElement.dataset.theme !== theme) document.documentElement.dataset.theme = theme
    for (const radio of themes) {
      if (radio.checked !== (radio.value === mode)) radio.checked = radio.value === mode
    }
  }

  systemLight.addEventListener('change', () => {
    if (state?.theme === 'system' && !changingTheme) updateTheme('system')
  })
  for (const radio of themes) radio.onchange = async () => {
    if (!radio.checked || changingTheme) return
    changingTheme = true
    updateTheme(radio.value)
    for (const control of themes) control.disabled = true
    await invoke('theme', radio.value)
    changingTheme = false
    for (const control of themes) control.disabled = false
    updateTheme(state.theme || 'dark')
    radio.focus({preventScroll:true})
  }

  function sync(controls, value) {
    for (const field of controls) {
      if (!field.disabled && field.checked !== !!value) field.checked = !!value
    }
  }
  for (const [key, controls] of Object.entries(switches)) {
    for (const field of controls) field.onchange = async () => {
      for (const control of controls) control.disabled = true
      await invoke(key, field.checked)
      for (const control of controls) control.disabled = false
      sync(controls, state[key])
    }
  }

  function step(second) {
    $('#welcomeFirst').hidden = $('#welcomeNext').hidden = $('#welcomeSkip').hidden = second
    $('#welcomeLast').hidden = $('#welcomeFinish').hidden = $('#welcomeBack').hidden = !second
    $('#welcomeStep').textContent = second ? 'Step 2 of 2' : 'Step 1 of 2'
    $('#welcomeTitle').textContent = second ? 'Stay connected' : 'Welcome to Campfire'
    welcome.classList.toggle('secondStep', second)
    welcome.scrollTop = 0
    $('#welcomeTitle').focus({ preventScroll:true })
  }

  async function finish() {
    if (closing) return
    closing = true
    if (await invoke('finishOnboarding')) {
      welcome.close()
      $('#new').focus({ preventScroll:true })
    }
    closing = false
  }
  $('#welcomeNext').onclick = () => step(true)
  $('#welcomeBack').onclick = () => step(false)
  $('#welcomeSkip').onclick = $('#welcomeFinish').onclick = finish
  welcome.oncancel = event => {
    event.preventDefault()
    finish()
  }

  $('#setupBrowser').onclick = $('#welcomeBrowser').onclick = () => {
    browser.showModal()
    browser.scrollTop = 0
  }
  for (const button of document.querySelectorAll('[data-browser]')) {
    button.onclick = async () => {
      button.disabled = true
      await invoke('openBrowser',button.dataset.browser)
      button.disabled = false
    }
  }
  $('#copyExtension').onclick = async () => {
    if (await invoke('copyExtension')) {
      $('#copyExtension').textContent = 'Copied'
      clearTimeout(copyTimer)
      copyTimer = setTimeout(() => { $('#copyExtension').textContent = 'Copy path' }, 2000)
    }
  }

  function draw(next) {
    const previous = state
    state = next
    if (!changingTheme && (!previous || previous.theme !== next.theme)) updateTheme(next.theme || 'dark')
    if (!previous || previous.storageWarning !== next.storageWarning) {
      const warning = $('#storageWarning')
      warning.hidden = !next.storageWarning
      warning.textContent = next.storageWarning || ''
      warning.title = warning.textContent
    }
    if (!previous || previous.extensionFolder !== next.extensionFolder) {
      $('#browserRow').hidden = $('#welcomeBrowser').parentElement.hidden = !next.extensionFolder
      $('#extensionPath').textContent = $('#extensionPath').title = next.extensionFolder || ''
    }
    if (!previous || previous.trayAvailable !== next.trayAvailable) {
      $('#hideTray').hidden = $('#trayRow').hidden = !next.trayAvailable
    }
    if (!previous || previous.startup !== next.startup) {
      $('#startupRow').hidden = $('#welcomeStartupRow').hidden = typeof next.startup !== 'boolean'
    }
    if (!previous || previous.notifications !== next.notifications) {
      $('#notificationRow').hidden = $('#welcomeNotifications').parentElement.hidden = typeof next.notifications !== 'boolean'
    }
    for (const [key, controls] of Object.entries(switches)) {
      if (!previous || previous[key] !== next[key]) sync(controls, next[key])
    }
    if (!previous || previous.folder !== next.folder) {
      for (const node of document.querySelectorAll('.folder')) node.title = node.textContent = next.folder || ''
    }
    if (next.onboarding && !next.mini && !closing && !document.querySelector('dialog[open]')) {
      welcome.showModal()
    }
  }
  return { draw }
}
