// The catalog and rules are shared by the desktop process and local preview.
// Only a catalog ID crosses IPC. Balances and prices come from the app.
export const visitors = [
  { id:'frog', name:'Pip', animal:'Frog', price:1 },
  { id:'bunny', name:'Clover', animal:'Rabbit', price:3 },
  { id:'owl', name:'Maple', animal:'Owl', price:5 },
  { id:'fox', name:'Ember', animal:'Fox', price:8 }
]
export const skies = { clear:'Clear', fireflies:'Fireflies', rain:'Rain', snow:'Snow', auto:'Changing' }
const count = n => Number.isSafeInteger(n) && n > 0 ? n : 0
const add = (n, delta) => Math.min(Number.MAX_SAFE_INTEGER, n + delta)
export function recordFile(stats, item) {
  stats.files = add(stats.files, 1)
  const bytes = count(item.received)
  stats.bytes = add(stats.bytes, bytes)
  stats.largest = Math.max(stats.largest, bytes)
  if (item.browser) stats.browser = add(stats.browser, 1)
  if (item.retryCount > 0) stats.retried = add(stats.retried, 1)
  if (item.organize) stats.organized = add(stats.organized, 1)
}

export function restoreCamp(value, balance, items) {
  const owned = visitors.filter(v => Array.isArray(value?.owned) && value.owned.includes(v.id)).map(v => v.id)
  const companion = owned.includes(value?.companion) ? value.companion : 'none'
  const weather = typeof value?.weather === 'string' && Object.hasOwn(skies, value.weather) ? value.weather : 'clear'
  const stats = { files:0, bytes:0, largest:0, browser:0, retried:0, organized:0 }
  if (Number.isSafeInteger(value?.stats?.files) && value.stats.files >= 0) {
    for (const field of Object.keys(stats)) stats[field] = count(value.stats[field])
  } else {
    // Previous versions kept the lifetime completion count, but sizes only
    // for the finished files still in the list. Never invent cleared bytes.
    for (const item of items) if (item.status === 'completed') recordFile(stats, item)
    stats.files = Math.max(stats.files, count(balance))
  }
  return { owned, companion, weather, stats }
}

export function changeCamp(history, action, id) {
  const camp = history.camp
  if (typeof id !== 'string') throw new Error('Unknown camp option.')
  if (action === 'weather' && Object.hasOwn(skies, id)) {
    camp.weather = id
  } else if (action === 'companion' && (id === 'none' || camp.owned.includes(id))) {
    camp.companion = id
  } else if (action === 'unlock') {
    const visitor = visitors.find(v => v.id === id)
    if (!visitor) throw new Error('Unknown companion.')
    if (!camp.owned.includes(id)) {
      if (history.marshmallows < visitor.price) throw new Error('Finish more downloads to unlock this companion.')
      history.marshmallows -= visitor.price
      camp.owned.push(id)
    }
    camp.companion = id
  } else throw new Error('This camp option is unavailable.')
}

export function badges({stats,owned}) {
  return [
    ['First spark','Finish a download',stats.files,1,'check'],
    ['Trailblazer','Finish 10 downloads',stats.files,10,'download'],
    ['From the web','Finish a browser download',stats.browser,1,'link'],
    ['Well packed','Sort 5 downloads into folders',stats.organized,5,'folder'],
    ['Second chance','Finish after an automatic retry',stats.retried,1,'retry'],
    ['Big catch','Download a file of 100 MB or more',stats.largest,100000000,'down'],
    ['Camp friends','Unlock all four companions',owned.length,visitors.length,'heart'],
    ['Centurion','Finish 100 downloads',stats.files,100,'cup']
  ].map(([name,description,value,target,icon]) =>
    ({name,description,value,target,icon,earned:value>=target}))
}
