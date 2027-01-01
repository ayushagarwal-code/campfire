import { fileArt, icon } from './icons.js'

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

function details(node, item) {
  const { status, total, received, speed } = item
  const size = bytes(received) + (total > 0 ? ' of ' + bytes(total) : '')
  const parts = []
  if (item.browser && !node.closest('#compactBar') && status !== 'error') parts.push(['Browser'])
  if (status === 'completed') parts.push(['Completed','success','check'],[bytes(received)])
  if (status === 'error') parts.push([item.error || 'Download failed', 'failure'])
  if (status === 'canceled') parts.push(['Canceled'])
  if (status === 'paused') parts.push(['Paused'],[size])
  if (status === 'downloading') {
    parts.push([size])
    if (speed > 0) {
      parts.push([bytes(speed) + '/s','','down'])
      if (total > 0) parts.push([timeLeft(item)])
    } else if (!received) parts.push(['Connecting…'])
  }
  if (node.dataset.content === JSON.stringify(parts)) return
  node.dataset.content = JSON.stringify(parts)
  node.replaceChildren()
  for (const [text, cls, symbol] of parts) {
    const part = document.createElement('span')
    if (cls) part.className = cls
    if (symbol) part.innerHTML = icon(symbol)
    part.append(text)
    if (node.childElementCount) node.append(document.createElement('i'))
    node.append(part)
  }
}

function actions(item, mini, desktop) {
  const buttons = []
  const add = (action, text, symbol) => buttons.push(
    '<button data-action="' + action + '" aria-label="' + text + '" title="' + text + '">' + icon(symbol) + '</button>')
  switch (item.status) {
    case 'downloading': add('pause', 'Pause', 'pause'); break
    case 'paused': add('resume', 'Resume', 'play'); break
    case 'completed':
      if (desktop) add('show','Show in folder','folder')
      break
    default: add('retry','Retry download','retry')
  }
  if (!mini) {
    if (isActive(item)) add('cancel','Cancel download','close')
    else add('remove','Remove from list','close')
  }
  return buttons.join('')
}

export const isActive = item => ['downloading','paused'].includes(item.status)

function update(row, item, mini) {
  const { id, status, name } = item
  if (row.dataset.status !== status || row.dataset.id !== id) {
    row.dataset.id = id
    row.dataset.status = status
    row.className = (mini ? '' : 'item ') + status
    row.setAttribute('aria-label', name)
    row.innerHTML = (mini ? '' : fileArt(name)) +
      '<div class="info"><div class="summary"><span class="name"></span><span class="pct"></span></div>' +
      '<div class="track" role="progressbar" aria-label="Download progress"><div class="fill"></div></div>' +
      '<div class="meta"></div></div><div class="buttons">' + actions(item,mini,!!window.campfire) + '</div>'
  }
  const label = row.querySelector('.name')
  if (label.textContent !== name) {
    label.textContent = label.title = name
    row.setAttribute('aria-label', name)
    if (!mini) row.querySelector('.fileArt').outerHTML = fileArt(name)
  }
  const track = row.querySelector('.track')
  track.hidden = !isActive(item)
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
  details(row.querySelector('.meta'), item)
}

export function renderList(items, filter, mini, featured) {
  const compactBar = document.getElementById('compactBar')
  compactBar.hidden = !mini
  if (mini) {
    if (featured) update(compactBar, featured, true)
    else {
      compactBar.removeAttribute('data-id')
      compactBar.textContent = 'Ready for a download'
    }
    return
  }
  const groups = { all: items, active: items.filter(isActive), completed: items.filter(i => i.status === 'completed') }
  for (const tab of document.querySelectorAll('[data-tab]')) {
    tab.setAttribute('aria-pressed', filter === tab.dataset.tab)
    tab.querySelector('b').textContent = groups[tab.dataset.tab].length
  }
  document.getElementById('clear').hidden = !groups.completed.length || filter === 'active'
  const current = groups[filter]
  const list = document.getElementById('list')
  const empty = document.getElementById('empty')
  empty.hidden = current.length > 0
  if (!current.length) {
    const [heading, body] = {
      all: ['Your camp is ready', 'Drop a download link here or paste one with Ctrl + V.'],
      active: ['Nothing downloading', 'Start a new download to build up the fire.'],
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
