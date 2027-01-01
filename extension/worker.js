'use strict'

// A native port belongs to one download only. Campfire does not need browser
// cookies, request headers, referrers, tab access or the local download path.
const nativeHost = 'app.campfire.downloads'
const pending = new Map()
// Let the browser handle common active file types without launching the app.
// Campfire also validates the final server response, name, MIME and file bytes.
const browserOnly = /\.(?:exe|msi|msix|appx|com|bat|cmd|scr|ps1|hta|js|vbs|lnk|reg|html?|svg|crx|xpi)$/i

function directURL(value) {
  if (typeof value !== 'string' || value.length > 16384) return null
  try {
    const url = new URL(value)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null
    url.hash = ''
    return url
  } catch { return null }
}

function offer(item) {
  if (!item || item.state !== 'in_progress' || item.incognito || item.byExtensionId ||
      item.danger !== 'safe' || item.error) return null
  const original = directURL(item.url)
  const target = directURL(item.finalUrl || item.url)
  if (!original || !target || (original.protocol === 'https:' && target.protocol !== 'https:')) return null
  const filename = (item.filename || '').split(/[\\/]/).pop()
  const mime = (item.mime || '').split(';')[0].trim().toLowerCase()
  if (filename.length > 255 || mime.length > 255 ||
      ['application/x-chrome-extension', 'text/html', 'application/xhtml+xml'].includes(mime) ||
      [filename, target.pathname].some(name => browserOnly.test(name))) return null
  const total = Number.isSafeInteger(item.totalBytes) && item.totalBytes > 0 ? item.totalBytes : 0
  return { type: 'offer', url: target.href, filename, mime, total }
}

function connect() {
  const port = chrome.runtime.connectNative(nativeHost)
  let closed = false
  let reply
  port.onDisconnect.addListener(() => {
    // Chrome sets lastError if the bridge isn't installed or cannot start.
    void chrome.runtime.lastError
    closed = true
    reply?.(null)
  })
  port.onMessage.addListener(message => reply?.(message))
  function ask(message, expected, timeout) {
    return new Promise((resolve, reject) => {
      if (closed) return reject(new Error('Campfire disconnected'))
      const timer = setTimeout(() => reply(null), timeout)
      reply = response => {
        clearTimeout(timer)
        reply = null
        if (response?.type === expected) resolve(response)
        else reject(new Error('Campfire unavailable'))
      }
      try { port.postMessage(message) } catch { reply(null) }
    })
  }
  function close(abort = false) {
    if (closed) return
    closed = true
    reply?.(null)
    if (abort) {
      try { port.postMessage({ type: 'abort' }) } catch { /* Already disconnected. */ }
    }
    try { port.disconnect() } catch { /* A failed port must not prevent browser resume. */ }
  }
  return { ask, close }
}

async function find(id) {
  const [item] = await chrome.downloads.search({ id })
  return item
}

function stillPaused(item, request) {
  const now = offer(item)
  return now && item.paused && now.url === request.url &&
    (!request.filename || request.filename === now.filename) &&
    (!request.mime || request.mime === now.mime) &&
    (!request.total || request.total === now.total)
}

async function capture(id, task) {
  let accepted = false
  try {
    if (!(await chrome.storage.local.get({ enabled: true })).enabled) return
    // The onCreated snapshot may be stale by the time the worker wakes up.
    const current = await find(id)
    if (!offer(current) || current.paused || task.stopped) return
    await chrome.downloads.pause(id)
    task.ownsPause = true
    let paused = await find(id)
    // Chrome can publish onCreated before determining the destination filename.
    if (paused?.paused && !paused.filename) {
      await new Promise(resolve => setTimeout(resolve, 120))
      paused = await find(id)
    }
    const request = offer(paused)
    if (!request || !paused.paused || task.stopped) return
    task.channel = connect()
    await task.channel.ask(request, 'ready', 15000)

    // Campfire now has a matching file response and a writable destination.
    // Keep the browser's copy available until the app accepts the transfer.
    if (!stillPaused(await find(id), request) || task.stopped) return
    await task.channel.ask({ type: 'commit' }, 'accepted', 4000)
    if (!stillPaused(await find(id), request) || task.stopped) return
    task.canceling = true
    await chrome.downloads.cancel(id)
    accepted = true
  } catch {
    // A missing app, protected file, rejected offer or timeout stays in the browser.
  } finally {
    task.channel?.close(!accepted)
    if (!accepted && task.ownsPause) {
      try { await chrome.downloads.resume(id) } catch { /* Already resumed, canceled or complete. */ }
    }
    pending.delete(id)
  }
}

chrome.downloads.onCreated.addListener(item => {
  if (item.paused || !offer(item) || pending.has(item.id)) return
  const task = {}
  pending.set(item.id, task)
  void capture(item.id, task)
})

// Respect manual changes while waiting for the native app. Never override a
// second pause made by the user after they resumed our temporary pause.
chrome.downloads.onChanged.addListener(delta => {
  const task = pending.get(delta.id)
  if (!task || task.canceling) return
  if (delta.paused?.current === false ||
      (delta.state && delta.state.current !== 'in_progress')) {
    task.ownsPause = false
    task.stopped = true
    task.channel?.close(true)
  }
})

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || changes.enabled?.newValue !== false) return
  for (const task of pending.values()) {
    if (task.canceling) continue
    task.stopped = true
    task.channel?.close(true)
  }
})

async function check() {
  let channel
  try {
    channel = connect()
    const response = await channel.ask({ type: 'ping' }, 'pong', 12000)
    return { connected: true, version: response.version }
  } catch {
    return { connected: false }
  } finally {
    channel?.close()
  }
}

chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  if (message?.type !== 'check') return
  check().then(respond)
  return true
})
