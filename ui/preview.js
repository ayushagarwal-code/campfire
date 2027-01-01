// The browser tour is local-only. It never requests pasted URLs or writes to disk.
const MB = 1_000_000
function sample(id, name, size, percent, status, rate) {
  return { id, name, total: size * MB, received: size * MB * percent / 100,
    status, rate, speed: status === 'downloading' ? rate : 0, completedAt: Date.now() }
}
export function createPreview() {
  const state = { mini: false, marshmallows: 12, items: [
    sample('1', 'Forest textures.zip', 2400, 47, 'downloading', 6.2 * MB),
    sample('2', 'Rainy night.mp3', 18.6, 32, 'paused', 1.1 * MB),
    sample('3', 'Sunset lake.png', 5.8, 100, 'completed')
  ]}
  let callback, id = 3
  setInterval(() => {
    let changed = false
    for (const item of state.items) {
      if (item.status !== 'downloading') continue
      changed = true
      item.speed = Math.round(item.rate * (1 + Math.sin(performance.now() / 3000) * .04))
      item.received = Math.min(item.total, item.received + item.speed * .25)
      if (item.received === item.total) {
        item.status = 'completed'
        item.speed = 0
        item.completedAt = Date.now()
        state.marshmallows++
      }
    }
    if (changed) callback?.(structuredClone(state))
  }, 250)
  return {
    onChange(fn) { callback = fn },
    async invoke(action, value) {
      const item = state.items.find(job => job.id === value)
      switch (action) {
        case 'mini': state.mini = !state.mini; break
        case 'add': {
          const filename = new URL(value).pathname.split('/').pop() || 'download'
          let name
          try { name = decodeURIComponent(filename) } catch { name = filename }
          state.items.unshift(sample(String(++id), name, 48, 0, 'downloading', 5 * MB))
          break
        }
        case 'pause': if (item?.status === 'downloading') item.status = 'paused'; break
        case 'resume': if (item?.status === 'paused') item.status = 'downloading'; break
        case 'cancel': if (item && item.status !== 'completed') item.status = 'canceled'; break
        case 'retry': if (item?.status === 'canceled') { item.received = 0; item.status = 'downloading' } break
        case 'remove': state.items = state.items.filter(job => job !== item); break
        case 'clearCompleted': state.items = state.items.filter(job => job.status !== 'completed'); break
      }
      return structuredClone(state)
    }
  }
}
