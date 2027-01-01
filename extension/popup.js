'use strict'
const enabled = document.querySelector('#enabled')
const check = document.querySelector('#check')
const statusLine = document.querySelector('#status')

async function load() {
  enabled.checked = (await chrome.storage.local.get({enabled:true})).enabled
  enabled.disabled = false
}
enabled.onchange = async () => {
  enabled.disabled = true
  try {
    await chrome.storage.local.set({enabled:enabled.checked})
    statusLine.dataset.ok = 'true'
    statusLine.textContent = enabled.checked ? 'Capture is on.' : 'New downloads will stay in this browser.'
  } finally { await load() }
}
check.onclick = async () => {
  check.disabled = true
  statusLine.textContent = 'Connecting to Campfire…'
  statusLine.dataset.ok = 'false'
  try {
    const response = await chrome.runtime.sendMessage({type:'check'})
    if (!response?.connected) throw new Error()
    statusLine.textContent = 'Connected to Campfire v' + response.version
    statusLine.dataset.ok = 'true'
  } catch {
    statusLine.textContent = 'Install Campfire v0.2.0 or later with the Windows installer, then try again.'
  } finally {
    check.disabled = false
  }
}
load()
