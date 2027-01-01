// The browser tour is local-only. It never requests pasted URLs or writes to disk.
const MB = 1_000_000
function sample(id, name, size, percent, status, rate) {
  return { id, name, total: size * MB, received: size * MB * percent / 100,
    status, rate, speed: status === 'downloading' ? rate : 0, completedAt: Date.now(),
    resumable: status !== 'completed', connections: status === 'downloading' ? 4 : 0 }
}
export function createPreview() {
  const state = {
    mini: false, marshmallows: 12,
    limits: { concurrent: 3, connections: 4, speed: 0, retries: 3 },
    items: [
      sample('1', 'Forest textures.zip', 2400, 47, 'downloading', 6.2 * MB),
      sample('2', 'Rainy night.mp3', 18.6, 32, 'paused', 1.1 * MB),
      sample('3', 'Sunset lake.png', 5.8, 100, 'completed')
    ]
  }
  let callback, id = 3, position = 0
  function enqueue(item) {
    item.status = 'queued'
    item.order = ++position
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
        item.queuePosition = 0
        running.push(item)
      } else item.queuePosition = ++rank
    }
    const maximum = speed ? speed * 1000 / running.length : Infinity
    const variation = 1 + Math.sin(performance.now() / 3000) * .04
    for (const item of running) item.speed = Math.floor(Math.min(maximum, item.rate * variation))
  }
  setInterval(() => {
    let changed = false
    for (const item of state.items) {
      if (item.status !== 'downloading') continue
      changed = true
      item.received = Math.min(item.total, item.received + item.speed * .25)
      if (item.received === item.total) {
        item.status = 'completed'
        item.speed = 0
        item.completedAt = Date.now()
        state.marshmallows++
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
      const item = state.items.find(job => job.id === value)
      switch (action) {
        case 'mini': state.mini = !state.mini; break
        case 'limits': state.limits = value; break
        case 'add': {
          const filename = new URL(value).pathname.split('/').pop() || 'download'
          let name
          try { name = decodeURIComponent(filename) } catch { name = filename }
          const job = sample(String(++id),name,48,0,'queued',5 * MB)
          enqueue(job)
          state.items.unshift(job)
          break
        }
        case 'pause': if (['downloading','queued'].includes(item?.status)) item.status = 'paused'; break
        case 'resume': if (item?.status === 'paused') enqueue(item); break
        case 'cancel': if (item && item.status !== 'completed') item.status = 'canceled'; break
        case 'retry': if (item?.status === 'canceled') { item.received = 0; enqueue(item) } break
        case 'remove': state.items = state.items.filter(job => job !== item); break
        case 'clearCompleted': state.items = state.items.filter(job => job.status !== 'completed'); break
      }
      schedule()
      return structuredClone(state)
    }
  }
}
