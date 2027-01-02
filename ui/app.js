import { setupCamp } from './shop.js'
import { setupAdd } from './add.js'
import { kinds } from './kinds.mjs'
import { icon, mallow } from './icons.js'
import { renderList, isActive, bytes } from './list.js'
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
$('#rewards').title = 'Marshmallow shop, companions and statistics'
const campUI = setupCamp(invoke, toast)
$('#clear').title = 'Clear completed'

function toast(text) {
  const node = $('#message')
  const host = Array.from(all('dialog[open]')).at(-1) || $('#app')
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

const defaultLimits = { concurrent: 3, connections: 4, speed: 0, retries: 3 }
const transferForm = $('#transfers form')

function updateActivity(active) {
  const { speed, concurrent } = state.limits || defaultLimits
  const limit = speed ? (speed % 1000 ? speed.toLocaleString('en-US') + ' KB/s' : speed / 1000 + ' MB/s') + ' limit' : ''
  $('#transferQuick').classList.toggle('limited', !!speed)
  $('#transferQuick').title = limit ? 'Transfer settings · ' + limit : 'Transfer settings'
  $('#rateLabel').textContent = limit || 'Transfers'
  $('#limitsSummary').textContent = concurrent + (concurrent === 1 ? ' file' : ' files') + ' at once · ' + (limit || 'No speed limit')
  const queued = active.filter(item => item.status === 'queued').length
  const total = active.reduce((sum, item) => sum + (item.status === 'downloading' ? item.speed || 0 : 0), 0)
  $('#activity').hidden = !(queued || total)
  $('#overallRate').hidden = !total
  $('#overallRate span:last-child').textContent = bytes(total) + '/s'
  $('#queueCount').hidden = !queued
  $('#queueCount').textContent = queued + ' queued'
}

function updateResumeGuide() {
  const forget = state.windowsBuild && !$('#browserResume').checked
  $('#resumeGuide').textContent = 'On restart, saved downloads resume or start over, depending on the server. Paused files stay paused.' +
    (forget ? ' Campfire clears browser links on exit.' : '')
}

function setLimits(fields, remember) {
  transferForm.elements.concurrent.value = fields.concurrent
  transferForm.elements.connections.value = fields.connections
  transferForm.elements.speed.value = fields.speed || ''
  transferForm.elements.retries.value = fields.retries
  $('#browserResumeRow').hidden = !state.windowsBuild
  $('#browserResume').checked = !!remember
  $('#limitsError').textContent = ''
  $('#speedLimit').removeAttribute('aria-invalid')
  updateResumeGuide()
}

function showTransfers() {
  if (!state || $('#transfers').open) return
  setLimits(state.limits || defaultLimits, state.browserResume)
  $('#transfers').showModal()
}

$('#transferQuick').onclick = showTransfers
$('#editLimits').onclick = showTransfers
$('#resetLimits').onclick = () => setLimits(defaultLimits, false)
$('#browserResume').onchange = updateResumeGuide
$('#speedLimit').oninput = () => {
  $('#limitsError').textContent = ''
  $('#speedLimit').removeAttribute('aria-invalid')
}
transferForm.onsubmit = async event => {
  event.preventDefault()
  const { concurrent, connections, speed, retries, browserResume } = transferForm.elements
  if (!speed.validity.valid || (speed.valueAsNumber > 0 && speed.valueAsNumber < 16)) {
    $('#limitsError').textContent = 'Enter a whole number from 16 to 1,000,000 KB/s, or leave the limit blank.'
    speed.setAttribute('aria-invalid','true')
    speed.focus()
    return
  }
  const value = {
    concurrent: Number(concurrent.value), connections: Number(connections.value),
    speed: Number(speed.value), retries: Number(retries.value)
  }
  if (state.windowsBuild) value.browserResume = browserResume.checked
  const submit = transferForm.querySelector('[type=submit]')
  submit.disabled = true
  if (await invoke('limits',value)) $('#transfers').close()
  submit.disabled = false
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
  $('#organize').checked = next.organize === true
  updateControl(next)
  if (changedMode) {
    setupIcon($('#compact'), state.mini ? 'expand' : 'small', state.mini ? 'Expand Campfire' : 'Mini mode')
  }
  setupIcon($('#maximize'),state.maximized ? 'restore' : 'maximize',state.maximized ? 'Restore' : 'Maximize')
  $('#earned').textContent = state.marshmallows
  $('#hideTray').hidden = $('#trayRow').hidden = !state.trayAvailable
  $('#traySetting').checked = !!state.closeToTray
  campUI.draw(state)
  for (const node of all('.folder')) node.title = node.textContent = next.folder || ''
  const active = state.items.filter(isActive)
  updateActivity(active)
  const featured = active.find(item => item.status === 'downloading') ||
    active.find(item => item.status === 'retrying') || active.find(item => item.queuePosition === 1) ||
    active[0] || state.items.filter(i => i.status === 'scheduled').sort((a,b) => a.startAt - b.startAt)[0] || state.items[0]
  renderList(state.items,filter,state.mini,featured,$('#search').value,$('#kind').value)
  updateScene({ companion:state.camp.companion, weather:state.camp.weather, idle:!active.length, stopped:featured?.status !== 'downloading',
    amount:active.length && featured.total ? featured.received / featured.total : 0, won, still })
  if (won) celebrate()
}

async function invoke(action, value) {
  try { draw(await api.invoke(action,value)); return true }
  catch (error) {
    if ($('#add').open) $('#add .error').textContent = error.message
    else if ($('#transfers').open) $('#limitsError').textContent = error.message || 'Could not save transfer settings.'
    else toast(error.message || 'Could not complete this action.')
    return false
  }
}
function toggleFilter(tab) {
  filter = tab
  draw(state)
  $('main').scrollTop = 0
}

function resetSearch() {
  $('#search').value = ''
  $('#kind').value = ''
  $('#searchBar').hidden = true
  $('#find').setAttribute('aria-expanded','false')
}
function search(open) {
  if (open) {
    $('#searchBar').hidden = false
    $('#find').setAttribute('aria-expanded','true')
    $('main').scrollTop = 0
    $('#search').focus()
    $('#search').select()
  } else {
    resetSearch()
    $('#find').focus()
    draw(state)
  }
}
for (const kind of kinds) $('#kind').add(new Option(kind,kind))
$('#find').onclick = () => search($('#searchBar').hidden)
$('#endSearch').onclick = () => search(false)
$('#search').oninput = $('#kind').onchange = () => draw(state)
const newDownload = setupAdd({
  getState: () => state, invoke, toast, inspect: links => api.invoke('inspect',links),
  onAdded() {
    resetSearch()
    toggleFilter('all')
  }
})

function confirmAction(action,id) {
  const cancel = action === 'cancel'
  const item = state.items.find(i => i.id === id)
  if (cancel && !item) return
  $('#confirmTitle').textContent = cancel ? 'Cancel download?' : 'Clear completed downloads?'
  $('#confirmText').textContent = cancel
    ? item.name + (item.received ? ' will stop downloading. Canceling discards partial progress.' : ' will be canceled.')
    : 'Remove finished downloads from the list? Your files and marshmallows will stay.'
  $('#decline').textContent = cancel ? 'Keep download' : 'Go back'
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
$('#organize').onchange = async event => {
  const field = event.target
  field.disabled = true
  if (!await invoke('organize',field.checked)) field.checked = !!state.organize
  field.disabled = false
}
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
  if (state) { resetSearch(); toggleFilter('all') }
})
$('#settings').onclick = () => $('#preferences').showModal()
$('#rewards').onclick = campUI.open
$('#traySetting').onchange = async event => {
  const field = event.target
  field.disabled = true
  if (!await invoke('closeToTray',field.checked)) field.checked = !!state.closeToTray
  field.disabled = false
}
$('#new').onclick = () => newDownload()
$('#quickAdd').onclick = () => newDownload()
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
  if (action === 'reschedule') {
    const item = state.items.find(i => i.id === id && i.status === 'scheduled')
    if (item) newDownload.reschedule(item)
  } else if (action === 'startNow') {
    resetSearch()
    toggleFilter('all')
    invoke(action,id)
  } else if (action === 'cancel') confirmAction(action,id)
  else invoke(action,id)
})
document.addEventListener('keydown', event => {
  if ($('dialog[open]')) return
  if (event.ctrlKey && event.key.toLowerCase() === 'f' && !state?.mini) {
    event.preventDefault()
    search(true)
  }
  if (event.key === 'Escape') {
    if (state?.mini) invoke('mini')
    else if (!$('#searchBar').hidden) search(false)
  }
  if (event.ctrlKey && event.key.toLowerCase() === 'n') {
    event.preventDefault()
    newDownload()
  }
})
document.addEventListener('paste', event => {
  if (!$('dialog[open]') && event.target !== $('#search')) {
    event.preventDefault()
    newDownload(event.clipboardData.getData('text/plain').trim())
  }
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
  const link = event.dataTransfer.getData('text/uri-list').split(/\r?\n/).filter(v => v && !v.startsWith('#')).join('\n') ||
    event.dataTransfer.getData('text/plain')
  if ($('#add').open) {
    if (!$('#link').disabled) {
      $('#link').value = link
      $('#link').dispatchEvent(new Event('input'))
    }
  }
  else if (!link || !/^https?:/i.test(link)) toast('Drop a direct link to a file.')
  else newDownload(link)
})

api.onChange(draw)
await invoke('get')
if (desktop && prefs.read('sound','false') === 'true') sound(true)
