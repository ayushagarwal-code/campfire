'use strict'
const $ = id => document.getElementById(id)
const enabled = $('enabled')
const check = $('check')
const link = $('link')
const sites = $('sites')

function show(message, ok, node = $('status')) {
  node.textContent = message
  node.dataset.ok = String(ok)
}

function updateSites(list) {
  sites.value = list.join('\n')
  $('count').textContent = list.length ? ' (' + list.length + ')' : ''
}

async function load() {
  try {
    const settings = await chrome.storage.local.get({ enabled: true, sites: [] })
    enabled.checked = settings.enabled
    updateSites(settings.sites)
    enabled.disabled = sites.disabled = $('save').disabled = false
  } catch {
    show('Could not read capture settings. Reopen this extension to try again.', false)
  }
}

enabled.onchange = async () => {
  enabled.disabled = true
  try {
    await chrome.storage.local.set({ enabled: enabled.checked })
    show(enabled.checked ? 'Automatic capture is on.' : 'Automatic capture is off. Manual sends still work.', true)
  } catch {
    enabled.checked = !enabled.checked
    show('Could not change automatic capture. Try again.', false)
  } finally { enabled.disabled = false }
}

check.onclick = async () => {
  check.disabled = true
  show('Connecting to Campfire…')
  try {
    const response = await chrome.runtime.sendMessage({ type: 'check' })
    if (!response?.connected) throw new Error()
    show('Connected to Campfire v' + response.version, true)
  } catch {
    show('Install Campfire with the Windows installer, then try again.', false)
  } finally { check.disabled = false }
}

$('manual').onsubmit = async event => {
  event.preventDefault()
  if ($('send').disabled) return
  if (!link.value.trim()) {
    show('Paste a direct file link first.', false)
    link.focus()
    return
  }
  $('send').disabled = link.disabled = true
  show('Checking link…')
  try {
    const response = await chrome.runtime.sendMessage({ type: 'send', url: link.value.trim() })
    if (response.ok) link.value = ''
    show(response.message, response.ok)
  } catch {
    show('Could not confirm the transfer. Check Campfire before trying again.', false)
  } finally { $('send').disabled = link.disabled = false }
}

// Only normalized domain names go in the browser profile. Reject pasted URLs,
// paths, credentials, ports and wildcards rather than silently storing them.
function parseSites(text) {
  const result = new Set()
  for (const line of text.split(/\r?\n/)) {
    const name = line.trim()
    if (!name) continue
    if (/[\s:/\\?#@%*]/.test(name)) throw new Error()
    const host = new URL('https://' + name).hostname.replace(/\.$/, '')
    if (!host.includes('.') || host.length > 253 ||
        host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) throw new Error()
    result.add(host)
    if (result.size > 100) throw new Error()
  }
  return [...result]
}

$('exceptions').onsubmit = async event => {
  event.preventDefault()
  const feedback = $('domainStatus')
  let list
  try { list = parseSites(sites.value) }
  catch {
    show('Enter up to 100 domains, one per line. Omit https://, paths and wildcards.', false, feedback)
    sites.focus()
    feedback.scrollIntoView({ block: 'nearest' })
    return
  }
  $('save').disabled = sites.disabled = true
  try {
    await chrome.storage.local.set({ sites: list })
    updateSites(list)
    show(list.length ? 'Download domains saved.' : 'Domain list cleared.', true, feedback)
  } catch {
    show('Could not save the domain list. Try again.', false, feedback)
  } finally {
    $('save').disabled = sites.disabled = false
    feedback.scrollIntoView({ block: 'nearest' })
  }
}
sites.oninput = () => { $('domainStatus').textContent = '' }

async function menuResult() {
  const text = await chrome.action.getBadgeText({})
  if (!text) return
  const title = await chrome.action.getTitle({})
  if (title.startsWith('Campfire · ') && !$('status').textContent) {
    show(title.slice('Campfire · '.length), text === '…' ? undefined : text === '✓')
  }
  if (text !== '…') {
    await chrome.action.setBadgeText({ text: '' })
    await chrome.action.setTitle({ title: 'Campfire' })
  }
}

load()
menuResult().catch(() => {})
