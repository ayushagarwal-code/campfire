// The browser tour is local-only. It never requests pasted URLs or writes to disk.
import { restoreCamp, changeCamp, recordFile } from './camp.mjs'

const MB = 1_000_000
function sample(id, name, size, percent, status, rate) {
  return { id, name, total:size * MB, received:size * MB * percent / 100,
    status, rate, speed:status === 'downloading' ? rate : 0,
    resumable:status !== 'completed', connections:status === 'downloading' ? 4 : 0 }
}
export function createPreview() {
  const state = {
    mini:false, marshmallows:12, organize:false, theme:'dark', notifications:false,
    limits:{ concurrent:3, connections:4, speed:0, retries:3 },
    items:[
      sample('1', 'Forest textures.zip', 2400, 47, 'downloading', 6.2 * MB),
      sample('2', 'Rainy night.mp3', 18.6, 32, 'paused', 1.1 * MB),
      sample('3', 'Sunset lake.png', 5.8, 100, 'completed')
    ]
  }
  state.camp = restoreCamp(null, state.marshmallows, state.items)
  // Keep pasted links out of snapshots, even in the sample UI.
  const sources = new WeakMap()
  let callback, id = 3, position = 0, front = 0
  function enqueue(item) {
    item.status = 'queued'
    delete item.startAt
    item.order = ++position
  }
  function pause(item) {
    if (!['downloading','queued'].includes(item?.status)) return
    item.status = 'paused'
    item.speed = item.connections = 0
    delete item.queuePosition
  }
  function available(links, allowDuplicates) {
    const unique = new Set(links)
    if (!allowDuplicates) {
      for (const item of state.items) {
        if (!['completed','canceled'].includes(item.status)) unique.delete(sources.get(item))
      }
    }
    return unique
  }
  function add({links, startAt = 0, allowDuplicates = false}) {
    const unique = available(links, allowDuplicates)
    for (const link of unique) {
      const filename = new URL(link).pathname.split('/').pop() || 'download'
      let name
      try { name = decodeURIComponent(filename) } catch { name = filename }
      const job = sample(String(++id), name, 48, 0, 'scheduled', 5 * MB)
      job.organize = state.organize
      sources.set(job, link)
      if (startAt) job.startAt = startAt
      else enqueue(job)
      state.items.unshift(job)
    }
    return {added:unique.size, skipped:links.length - unique.size}
  }
  function schedule() {
    const { concurrent, connections, speed } = state.limits
    const running = state.items.filter(item => item.status === 'downloading')
    const waiting = state.items.filter(item => item.status === 'queued').sort((a,b) => a.order - b.order)
    let rank = 0
    for (const item of waiting) {
      if (running.length < concurrent) {
        item.status = 'downloading'
        item.connections = connections
        delete item.queuePosition
        running.push(item)
      } else item.queuePosition = ++rank
    }
    const maximum = speed && running.length ? speed * 1000 / running.length : Infinity
    const variation = 1 + Math.sin(performance.now() / 3000) * .04
    for (const item of running) item.speed = Math.floor(Math.min(maximum, item.rate * variation))
  }
  setInterval(() => {
    const now = Date.now()
    const due = state.items.filter(i => i.status === 'scheduled' && i.startAt <= now)
    due.sort((a,b) => a.startAt - b.startAt || Number(a.id) - Number(b.id)).forEach(enqueue)
    let changed = due.length > 0
    for (const item of state.items) {
      if (item.status !== 'downloading') continue
      changed = true
      item.received = Math.min(item.total, item.received + item.speed * .25)
      if (item.received === item.total) {
        item.status = 'completed'
        item.speed = item.connections = 0
        item.resumable = false
        item.completedAt = now
        sources.delete(item)
        state.marshmallows++
        recordFile(state.camp.stats, item)
      }
    }
    if (changed) {
      schedule()
      callback?.(structuredClone(state))
    }
  },250)
  return {
    onChange(fn) { callback = fn },
    async invoke(action, value) {
      const item = state.items.find(job => job.id === (value?.id ?? value))
      let batch
      switch (action) {
        case 'mini': state.mini = !state.mini; break
        case 'limits': state.limits = value; break
        case 'organize': state.organize = value; break
        case 'theme': state.theme = value; break
        case 'notifications': state.notifications = value; break
        case 'unlock': case 'weather': case 'companion': changeCamp(state, action, value); break
        case 'inspect': return {duplicates:value.length - available(value, false).size}
        case 'add': batch = add({links:[value]}); break
        case 'addBatch': batch = add(value); break
        case 'startNow': if (item?.status === 'scheduled') enqueue(item); break
        case 'reschedule':
          if (item?.status !== 'scheduled') throw new Error('This download is no longer scheduled.')
          item.startAt = value.startAt
          break
        case 'prioritize': if (item?.status === 'queued') item.order = --front; break
        case 'pause': pause(item); break
        case 'pauseAll': state.items.forEach(pause); break
        case 'resumeAll':
          state.items.filter(job => job.status === 'paused')
            .sort((a,b) => (a.order || 0) - (b.order || 0)).forEach(enqueue)
          break
        case 'resume': if (item?.status === 'paused') enqueue(item); break
        case 'cancel':
          if (item && item.status !== 'completed') {
            pause(item)
            item.status = 'canceled'
            item.received = 0
            delete item.startAt
          }
          break
        case 'retry': if (item?.status === 'canceled') enqueue(item); break
        case 'remove': state.items = state.items.filter(job => job !== item); break
        case 'clearCompleted': state.items = state.items.filter(job => job.status !== 'completed'); break
      }
      schedule()
      return structuredClone(batch ? { ...state, batch } : state)
    }
  }
}
