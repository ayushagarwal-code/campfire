import { fileArt, icon } from './icons.js'
import { kindOf } from './kinds.mjs'

const scheduledDate = new Intl.DateTimeFormat(undefined, {
  month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit'
})

export function bytes(amount) {
  if (!Number.isFinite(amount) || amount < 1) return '0 B'
  const unit = Math.min(4, Math.floor(Math.log10(amount) / 3))
  const value = amount / (1000 ** unit)
  return Number(value.toFixed(unit === 0 || value >= 100 ? 0 : 1)) + ' ' + ['B','KB','MB','GB','TB'][unit]
}

function timeLeft(item) {
  const seconds = Math.max(1, Math.ceil((item.total - item.received) / item.speed))
  if (seconds < 60) return seconds + 's left'
  if (seconds < 3600) return Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's left'
  return Math.floor(seconds / 3600) + 'h ' + Math.floor(seconds % 3600 / 60) + 'm left'
}

function retryLabel(label) {
  const remaining = Math.ceil((Number(label.dataset.retryAt) - Date.now()) / 1000)
  return remaining > 0 ? label.dataset.attempt + ' in ' + remaining + 's' : 'Retrying…'
}

// Retry waits need a clock even when the download engine has no byte updates.
let countdown
function updateCountdowns() {
  let waiting = false
  for (const label of document.querySelectorAll('[data-retry-at]')) {
    label.textContent = retryLabel(label)
    if (Number(label.dataset.retryAt) > Date.now()) waiting = true
  }
  countdown = waiting ? setTimeout(updateCountdowns, 500) : null
}

function details(node, item, mini) {
  const { status, total, received, speed } = item
  const size = bytes(received) + (total > 0 ? ' of ' + bytes(total) : '')
  const parts = []
  if (status === 'scheduled') {
    parts.push([scheduledDate.format(item.startAt), 'scheduledTime', 'clock'])
  }
  if (status === 'queued') {
    parts.push([item.queuePosition ? 'Queued #' + item.queuePosition : 'Queued','waiting','queue'])
    if (received || total) parts.push([received ? size : bytes(total)])
  }
  if (status === 'retrying') {
    parts.push([item.retryCount ? 'Retry ' + item.retryCount : 'Retry','waiting','clock',item.retryAt || 0])
    if (received) parts.push([size])
  }
  if (status === 'completed') parts.push(['Completed','success','check'],[bytes(received)])
  if (status === 'error') parts.push([item.error || 'Download failed', 'failure'])
  if (status === 'canceled') parts.push(['Canceled'])
  if (status === 'paused') {
    parts.push(['Paused'])
    if (received || total) parts.push([size])
  }
  if (status === 'downloading') {
    parts.push([size])
    if (speed > 0) {
      parts.push([bytes(speed) + '/s','','down'])
      if (total > 0) parts.push([timeLeft(item)])
    } else if (!received) parts.push(['Connecting…'])
  }
  if (!mini && item.organize && status === 'completed') parts.push([kindOf(item.name), '', 'folder'])
  if (!mini && item.browser && status !== 'error') parts.push(['Browser'])
  const content = JSON.stringify(parts)
  if (node.dataset.content === content) return
  node.dataset.content = content
  node.replaceChildren()
  for (const [text, cls, symbol, retryAt] of parts) {
    const part = document.createElement('span')
    if (cls) part.className = cls
    if (symbol) part.innerHTML = icon(symbol)
    if (retryAt !== undefined) {
      const label = document.createElement('span')
      label.dataset.retryAt = retryAt
      label.dataset.attempt = text
      label.textContent = retryLabel(label)
      part.append(label)
      if (!countdown) countdown = setTimeout(updateCountdowns, 500)
    } else part.append(text)
    if (node.childElementCount) node.append(document.createElement('i'))
    node.append(part)
  }
}

function actions(item, mini, desktop) {
  const buttons = []
  const add = (action, text, symbol) => buttons.push(
    '<button data-action="' + action + '" aria-label="' + text + '" title="' + text + '">' + icon(symbol) + '</button>')
  switch (item.status) {
    case 'scheduled':
      add('startNow', 'Start now', 'play')
      if (!mini) add('reschedule', 'Change start time', 'clock')
      break
    case 'queued':
      if (!mini && item.queuePosition > 1) add('prioritize', 'Move to front of queue', 'first')
      add('pause', 'Pause', 'pause')
      break
    case 'retrying': case 'downloading': add('pause', 'Pause', 'pause'); break
    case 'paused': add('resume', 'Resume', 'play'); break
    case 'completed':
      if (desktop) add('show','Show in folder','folder')
      break
    default: add('retry','Retry download','retry')
  }
  if (!mini) {
    if (isActive(item) || item.status === 'scheduled') add('cancel','Cancel download','close')
    else add('remove','Remove from list','close')
  }
  return buttons.join('')
}

export const isActive = item => ['downloading','paused','queued','retrying'].includes(item.status)

// Each IPC or preview event supplies a new immutable snapshot. Avoid reformatting
// every old completion on each progress update or rebuilding its SVG and buttons.
const painted = new WeakMap()
const rowFields = ['id','status','name','received','total','speed','connections','resumable','startAt',
  'organize','browser','queuePosition','retryCount','retryAt','error']

function update(row, item, mini) {
  const previous = painted.get(row)
  if (previous && rowFields.every(key => previous[key] === item[key])) return
  painted.set(row,item)
  const { id, status, name } = item
  const position = status === 'queued' && item.queuePosition > 1 ? 'later' : ''
  const rebuild = row.dataset.status !== status || row.dataset.id !== id || row.dataset.position !== position
  if (rebuild) {
    row.dataset.position = position
    row.dataset.id = id
    row.dataset.status = status
    row.className = (mini ? '' : 'item ') + status
    row.setAttribute('aria-label', name)
    row.innerHTML = (mini ? '' : fileArt(name)) +
      '<div class="info"><div class="summary"><span class="name"></span><span class="transferInfo" hidden></span><span class="pct"></span></div>' +
      '<div class="track" role="progressbar" aria-label="Download progress"><div class="fill"></div></div>' +
      '<div class="meta"></div></div><div class="buttons">' + actions(item,mini,!!window.campfire) + '</div>'
  }
  const label = row.querySelector('.name')
  if (label.textContent !== name) {
    label.textContent = label.title = name
    row.setAttribute('aria-label', name)
    if (!mini && !rebuild) row.querySelector('.fileArt').outerHTML = fileArt(name)
  }
  const capabilities = row.querySelector('.transferInfo')
  const multiple = status === 'downloading' && item.connections > 1
  const resumable = isActive(item) && item.resumable
  const caption = multiple ? item.connections + ' connections' : resumable ? 'Resumable' : ''
  if (capabilities.dataset.caption !== caption) {
    capabilities.dataset.caption = caption
    capabilities.hidden = mini || !caption
    capabilities.innerHTML = caption ? icon(multiple ? 'connections' : 'check') : ''
    capabilities.append(caption)
    capabilities.title = multiple ? 'Active connections for this file' : 'This server supports resuming partial downloads'
  }
  const track = row.querySelector('.track')
  track.setAttribute('aria-label', name + ' progress')
  track.hidden = !isActive(item) || (status !== 'downloading' && !item.received)
  if (isActive(item)) {
    const pct = item.total ? Math.min(99.9, item.received / item.total * 100) : 0
    const rounded = Math.floor(pct)
    const unknown = !item.total
    row.querySelector('.pct').textContent = unknown ? '' : rounded + '%'
    track.classList.toggle('unknown', unknown && status === 'downloading')
    track.firstElementChild.style.width = (unknown ? 28 : pct) + '%'
    if (unknown) track.removeAttribute('aria-valuenow')
    else track.setAttribute('aria-valuenow', rounded)
  }
  details(row.querySelector('.meta'), item, mini)
}

// Search and tab counts cover the full history. Only materialize the requested
// rows, rather than creating thousands of elements when the window opens.
const pageSize = 100
let shown = pageSize, previousFilter, previousQuery, previousKind
export function showMore() { shown += pageSize }

export function renderList(items, filter, mini, featured, query, kind) {
  const compactBar = document.getElementById('compactBar')
  compactBar.hidden = !mini
  if (mini) {
    if (featured) update(compactBar, featured, true)
    else {
      painted.delete(compactBar)
      compactBar.removeAttribute('data-id')
      compactBar.textContent = 'Ready for a download'
    }
    return
  }
  const needle = query.trim().normalize().toLocaleLowerCase()
  if (filter !== previousFilter || needle !== previousQuery || kind !== previousKind) {
    previousFilter = filter
    previousQuery = needle
    previousKind = kind
    shown = pageSize
  }
  const results = !kind && !needle ? items : items.filter(i => (!kind || kindOf(i.name) === kind) &&
    (!needle || i.name.normalize().toLocaleLowerCase().includes(needle)))
  const groups = {
    all: results, active: results.filter(isActive),
    scheduled: results.filter(i => i.status === 'scheduled'),
    completed: results.filter(i => i.status === 'completed')
  }
  for (const tab of document.querySelectorAll('[data-tab]')) {
    const selected = filter === tab.dataset.tab
    if (tab.ariaPressed !== String(selected)) tab.ariaPressed = String(selected)
    const count = tab.querySelector('b')
    const amount = String(groups[tab.dataset.tab].length)
    if (count.textContent !== amount) count.textContent = amount
  }
  const searching = !!(needle || kind)
  document.getElementById('clear').hidden = searching || !groups.completed.length || !['all','completed'].includes(filter)
  document.getElementById('pauseAll').hidden = searching || !groups.active.some(i => i.status !== 'paused')
  document.getElementById('resumeAll').hidden = searching || !groups.active.some(i => i.status === 'paused')
  const matches = groups[filter]
  if (filter === 'scheduled') matches.sort((a,b) => a.startAt - b.startAt)
  const current = matches.slice(0,shown)
  const more = document.getElementById('moreDownloads')
  const remaining = matches.length - shown
  more.hidden = remaining <= 0
  if (remaining > 0) {
    const label = 'Show ' + Math.min(pageSize,remaining) + ' more (' + remaining + ' left)'
    if (more.textContent !== label) more.textContent = label
  }
  const list = document.getElementById('list')
  const empty = document.getElementById('empty')
  empty.hidden = current.length > 0
  if (!current.length) {
    const [heading, body] = searching ? ['No matches', 'Try another name, file type or tab.'] : {
      all: ['Your camp is ready', 'Drop a download link here or paste one with Ctrl + V.'],
      active: ['Nothing downloading', 'Start a new download to build up the fire.'],
      scheduled: ['No scheduled downloads', 'Choose New download, then switch on Schedule for later.'],
      completed: ['No completed downloads', 'Finished downloads will appear here.']
    }[filter]
    empty.querySelector('h2').textContent = heading
    empty.querySelector('p').textContent = body
  }
  // Preserve focus, pointer state and progress transitions as new byte counts arrive.
  const nodes = new Map(Array.from(list.children, row => [row.dataset.id, row]))
  current.forEach((item,index) => {
    const row = nodes.get(item.id) || document.createElement('article')
    nodes.delete(item.id)
    update(row,item,false)
    if (list.children[index] !== row) list.insertBefore(row, list.children[index] || null)
  })
  for (const node of nodes.values()) node.remove()
}
