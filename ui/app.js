import { icon, mallow } from './icons.js'
import { renderList, isActive } from './list.js'
import { updateScene } from './scene.js'

const $ = selector => document.querySelector(selector)
const all = selector => document.querySelectorAll(selector)
const desktop = !!window.campfire
const api = window.campfire || (await import('./preview.js')).createPreview()
const prefs = {
  read(name, fallback) {
    try { return localStorage.getItem(name) ?? fallback } catch { return fallback }
  },
  save(name, value) {
    try { localStorage.setItem(name,value) } catch { toast('Could not save your preferences.') }
  }
}
let state, filter = 'all', rewardTimer, toastTimer
let still = prefs.read('still',String(matchMedia('(prefers-reduced-motion: reduce)').matches)) === 'true'

document.body.classList.toggle('desktop',desktop)
function setupIcon(node, name, label) {
  if (node.dataset.drawn !== name) {
    node.innerHTML = icon(name)
    node.dataset.drawn = name
  }
  if (label) node.setAttribute('aria-label',label)
  if (node.ariaLabel) node.title = node.ariaLabel
}
all('[data-icon]').forEach(node => setupIcon(node, node.dataset.icon))
all('[data-mallow]').forEach(node => { node.innerHTML = mallow })
$('#rewards').title = 'Toasted marshmallows'
$('#clear').title = 'Clear completed'

function toast(text) {
  const node = $('#message')
  const host = $('dialog[open]') || $('#app')
  if (node.parentNode !== host) host.append(node)
  node.hidden = false
  node.textContent = text
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { node.hidden = true },3400)
}

function celebrate() {
  $('.reward').hidden = false
  clearTimeout(rewardTimer)
  rewardTimer = setTimeout(() => { $('.reward').hidden = true },3350)
}

function updateControl(next) {
  const { windowsBuild, version, update } = next
  if (!update) return
  $('#autoRow').hidden = !windowsBuild
  $('#automatic').checked = next.automatic
  $('#installed').textContent = 'Campfire v' + version
  const button = $('#updateAction')
  const status = update.status
  const pending = next.items.some(isActive)
  button.disabled = ['checking', 'downloading'].includes(status) ||
    (status === 'ready' && pending) || (status === 'available' && !windowsBuild)
  const label = {
    available: 'Download v' + update.version,
    ready: 'Restart and update',
    checking: 'Checking…',
    downloading: update.progress + '%'
  }
  button.textContent = label[status] || 'Check for updates'
  const message = $('#updateStatus')
  message.textContent = status === 'ready' && pending ? 'Finish or cancel active downloads to restart.' :
    update.message || 'Updates come from the Campfire GitHub releases.'
  message.classList.toggle('failure',status === 'error')
  $('#settings').classList.toggle('badge', ['available','ready'].includes(status))
}

function draw(next) {
  const won = !!state && next.marshmallows > state.marshmallows
  const changedMode = !state || state.mini !== next.mini
  state = next
  document.body.classList.toggle('mini',state.mini)
  document.body.classList.toggle('still',still)
  $('#browserRow').hidden = !state.extensionFolder
  $('#extensionPath').textContent = $('#extensionPath').title = state.extensionFolder || ''
  $('#startupRow').hidden = typeof state.startup !== 'boolean'
  $('#startupSetting').checked = state.startup === true
  updateControl(next)
  if (changedMode) {
    setupIcon($('#compact'), state.mini ? 'expand' : 'small', state.mini ? 'Expand Campfire' : 'Mini mode')
  }
  setupIcon($('#maximize'),state.maximized ? 'restore' : 'maximize',state.maximized ? 'Restore' : 'Maximize')
  $('#earned').textContent = state.marshmallows
  $('#collectionTitle').textContent = state.marshmallows + ' toasted marshmallow' + (state.marshmallows === 1 ? '' : 's')
  for (const node of all('.folder')) node.title = node.textContent = next.folder || ''
  const active = state.items.filter(isActive)
  const featured = active.find(item => item.status === 'downloading') || active[0] || state.items[0]
  renderList(state.items,filter,state.mini,featured)
  updateScene({ idle:!active.length, stopped:featured?.status === 'paused',
    amount:active.length && featured.total ? featured.received / featured.total : 0, won, still })
  if (won) celebrate()
}

async function invoke(action, value) {
  try { draw(await api.invoke(action,value)); return true }
  catch (error) {
    if ($('#add').open) $('#add .error').textContent = error.message
    else toast(error.message || 'Could not complete this action.')
    return false
  }
}
function toggleFilter(tab) {
  filter = tab
  draw(state)
  $('main').scrollTop = 0
}

async function newDownload(link = '') {
  if ($('dialog[open]')) return
  if (state?.mini && !await invoke('mini')) return
  $('#link').value = link
  $('#add .error').textContent = ''
  $('#add').showModal()
  $('#link').focus()
}

$('#add form').onsubmit = async event => {
  event.preventDefault()
  const value = $('#link').value.trim()
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || value.length > 16384) {
      throw new TypeError()
    }
  } catch {
    $('#add .error').textContent = 'Enter an HTTP or HTTPS link without a username or password.'
    $('#link').focus()
    return
  }
  const button = $('#add [type=submit]')
  button.disabled = true
  if (await invoke('add',value)) {
    $('#add').close()
    $('#link').value = ''
    toggleFilter('all')
  }
  button.disabled = false
}

function confirmAction(action,id) {
  const cancel = action === 'cancel'
  const item = state.items.find(i => i.id === id)
  if (cancel && !item) return
  $('#confirmTitle').textContent = cancel ? 'Cancel download?' : 'Clear completed downloads?'
  $('#confirmText').textContent = cancel
    ? item.name + ' will stop downloading. You can retry from the beginning.'
    : 'Remove finished downloads from the list? Your files and marshmallows will stay.'
  $('#decline').textContent = cancel ? 'Keep downloading' : 'Go back'
  $('#agree').textContent = cancel ? 'Cancel download' : 'Clear completed'
  $('#agree').onclick = () => {
    $('#confirm').close()
    if (!cancel && filter === 'completed') filter = 'all'
    invoke(action,id)
  }
  $('#confirm').showModal()
}

async function sound(enable) {
  const audio = $('#woods')
  audio.volume = .62
  if (enable) {
    try { await audio.play() }
    catch { enable = false; toast('Sound is unavailable. Try the speaker button again.') }
  } else audio.pause()
  $('#audioSetting').checked = enable
  setupIcon($('#sound'),enable ? 'loud' : 'quiet',enable ? 'Mute campfire sounds' : 'Turn on campfire sounds')
  prefs.save('sound',String(enable))
}
$('#motionSetting').checked = still
$('#motionSetting').onchange = event => {
  still = event.target.checked
  prefs.save('still',String(still))
  draw(state)
}
$('#audioSetting').onchange = event => sound(event.target.checked)
$('#automatic').onchange = event => invoke('automatic',event.target.checked)
$('#updateAction').onclick = () => {
  const status = state.update.status
  const action = status === 'available' ? 'downloadUpdate' : status === 'ready' ? 'installUpdate' : 'checkUpdate'
  invoke(action)
}
$('#startupSetting').onchange = async event => {
  const checkbox = event.target
  const enabled = checkbox.checked
  checkbox.disabled = true
  if (!await invoke('startup',enabled)) checkbox.checked = !!state.startup
  checkbox.disabled = false
}
$('#sound').onclick = () => sound($('#woods').paused)
$('#setupBrowser').onclick = () => $('#browserSetup').showModal()
$('#copyExtension').onclick = async () => {
  if (await invoke('copyExtension')) {
    $('#copyExtension').textContent = 'Copied'
    setTimeout(() => { $('#copyExtension').textContent = 'Copy path' }, 2000)
  }
}
api.onCapture?.(() => {
  if (state && filter === 'completed') toggleFilter('all')
})
$('#settings').onclick = () => $('#preferences').showModal()
$('#rewards').onclick = () => $('#collection').showModal()
$('#new').onclick = () => newDownload()
$('#quickAdd').onclick = () => newDownload()
$('#example').onclick = () => {
  $('#link').value = 'https://example.com/Pine-trail.zip'
  $('#link').focus()
}
$('#compact').onclick = () => invoke('mini')
$('#restart').onclick = () => location.reload()
$('#clear').onclick = () => confirmAction('clearCompleted')
for (const button of all('.dismiss')) button.onclick = () => button.closest('dialog').close()
for (const tab of all('[data-tab]')) tab.onclick = () => toggleFilter(tab.dataset.tab)
document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]')
  if (!button) return
  const action = button.dataset.action
  const id = button.closest('[data-id]')?.dataset.id
  if (action === 'cancel') confirmAction(action,id)
  else invoke(action,id)
})
document.addEventListener('keydown', event => {
  if ($('dialog[open]')) return
  if (event.key === 'Escape' && state?.mini) invoke('mini')
  if (event.ctrlKey && event.key.toLowerCase() === 'n') {
    event.preventDefault()
    newDownload()
  }
})
document.addEventListener('paste', event => {
  if (!$('dialog[open]')) newDownload(event.clipboardData.getData('text/plain').trim())
})
document.addEventListener('dragover', event => {
  event.preventDefault()
  if (!state?.mini && !$('dialog[open]')) $('#drop').hidden = false
})
document.addEventListener('dragleave', event => {
  if (!event.relatedTarget) $('#drop').hidden = true
})
document.addEventListener('drop', event => {
  event.preventDefault()
  $('#drop').hidden = true
  const link = event.dataTransfer.getData('text/uri-list').split(/\r?\n/).find(v => v && !v.startsWith('#')) ||
    event.dataTransfer.getData('text/plain')
  if ($('#add').open) $('#link').value = link
  else if (!link || !/^https?:/i.test(link)) toast('Drop a direct link to a file.')
  else newDownload(link)
})

api.onChange(draw)
await invoke('get')
if (desktop && prefs.read('sound','false') === 'true') sound(true)
