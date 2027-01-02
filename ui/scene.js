import { drawCompanion } from './companions.js'

// All geometry uses the same pixel grid as the lakeside scene.
const canvas = document.querySelector('#lights')
const ctx = canvas.getContext('2d')
const { floor, sin, cos, max, min, PI } = Math
const center = 264
const floorY = 154
let progress = 0, resting = true, paused = false, reduced = false
let wonAt = -10000, tossedAt = -10000, tick
let visitor = 'none', weatherMode = 'clear'
const cycle = ['clear','fireflies','rain','snow']
const interval = 4 * 60 * 1000

function block(x, y, w, h, color) {
  ctx.fillStyle = color
  ctx.fillRect(Math.round(x), Math.round(y), w, h)
}

function oval(x, y, w, h, color) {
  for (let i = -h; i <= h; i++) {
    const r = Math.round(w * Math.sqrt(1 - (i / (h + 0.3)) ** 2))
    block(x - r, y + i, 2 * r + 1, 1, color)
  }
}

function glow(x, y, radius, color) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius)
  g.addColorStop(0, color)
  g.addColorStop(1, 'rgba(255,90,8,0)')
  ctx.fillStyle = g
  ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius)
}

function glint(x, y, r, color) {
  block(x, y - r, 1, r * 2 + 1, color)
  block(x - r, y, r * 2 + 1, 1, color)
  block(x, y, 1, 1, '#fffde1')
}

// The cut faces and individual sections of bark stay aligned on a whole-pixel grid.
function log(x, y, dx, dy, size = 4) {
  const w = Math.abs(dx)
  for (let i = w; i >= 0; i--) {
    const a = x + Math.sign(dx) * i, b = y + dy * i / w
    block(a, b - size - 1, 1, size * 2 + 3, '#3f1723')
    block(a, b - size, 1, size + 4, '#79242a')
    block(a, b - size, 1, size, '#c34523')
    block(a, b - size, 1, 1, '#ff962d')
    if (i % 7 < 5) block(a, b - size + 1, 1, 1, '#fc6620')
    if ((i + x) % 11 < 8) block(a, b, 1, 1, '#551924')
    if (i % 9 < 5) block(a, b + 2, 1, 1, '#a73721')
  }
  oval(x, y, size + 1, size + 1, '#421927')
  oval(x, y, size, size, '#c85935')
  oval(x, y - 1, size, size - 1, '#ffaf54')
  oval(x, y, size - 1, size - 1, '#8d3521')
  oval(x, y, size - 2, size - 2, '#ec733b')
  block(x - 1, y, 2, 1, '#9f381e')
}

function pit(stage) {
  const x = center, y = floorY
  oval(x, y + 5, 34, 6, '#70263280')
  oval(x, y + 4, 29, 6, '#55182b')
  for (const [a,b,w,h] of [[-28,0,6,4],[27,2,5,3],[-23,6,6,3],[20,6,7,4],[0,8,6,3]]) {
    oval(x+a, y+b, w, h, '#492033')
    oval(x+a, y+b-1, w-1, h-1, '#874037')
    block(x+a-2, y+b-h+1, 4, 1, '#e18042')
  }
  log(x - 22, y + 1, 43, -7)
  if (stage >= 2) log(x + 22, y, -41, -7)
  if (stage >= 3) log(x - 19, y - 4, 32, -5, 3)
  if (stage >= 4) log(x + 18, y - 5, -31, -4, 3)
}

const colors = ['#e74318', '#ff6614', '#ff9520', '#ffca23', '#ffed68', '#fffac0']
function flames(t, height, width, bottom) {
  // Overlapping rising tongues of heat. Each horizontal slice is quantized to the palette.
  const tongues = [
    [-0.68, .54 + .12 * sin(t * 5), .30, 2.5],
    [-0.28, .76 + .13 * cos(t * 6.4), .44, .8],
    [.04, 1 + .08 * cos(t * 4.6), .53, .3],
    [.49, .62 + .16 * sin(t * 4.4), .42, 4],
    [.84, .44 + .12 * cos(t * 6), .23, 1.7]
  ]
  for (let row = 0; row < height * 1.1; row++) {
    const z = row / height
    const wind = (sin(t * 3.8 - z * 8) * .16 + .15 * sin(t * 5.1 - z * 5.4)) * (z + .04)
    const slices = []
    for (const [x,h,r,o] of tongues) {
      if (z >= h) continue
      const u = z / h
      const a = x * (1 - .36 * u) + wind + .10 * sin(t * 5 - u * 9 + o)
      const radius = r * (1 - u ** 1.2) * (1 + .22 * sin(t * 9 - row * .39 + o)) + .016
      slices.push([a, radius, 1 - u * .75])
    }
    const w = Math.ceil(width * 1.3)
    for (let col = -w; col <= w; col++) {
      let heat = 0
      for (const [a,r,f] of slices) {
        const v = (col / width - a) / r
        if (v * v < 1) heat += (1 - v * v) * f
      }
      heat *= min(1, (row + 4) / 10)
      if (heat > .005) block(center + col, bottom - row, 1, 1, colors[min(5, floor(heat * 4.15))])
    }
  }
}

function night(t, weather) {
  const wet = weather === 'rain' || weather === 'snow'
  for (let i = 0; !wet && i < 25; i++) {
    const light = sin(t * 1.9 + i * 7.7)
    if (light < .04) continue
    ctx.globalAlpha = .85 * light
    const x = (i * 131.23) % 529 + 6 + sin(t * .54 + i) * 6
    const y = 78 + (i * 31.6) % 88 + cos(t * .90 + i) * 4
    glow(x, y, 4, '#ffba1fba')
    block(x, y, 1, 1, '#fff993')
  }
  for (const [x,y] of [[240,10],[340,34],[208,26],[293,27],[176,13],[404,8],[276,107],[264,118],[232,111],[291,99]]) {
    const value = sin(t * 1.8 + x)
    ctx.globalAlpha = max(0, value * .65)
    if (!wet && value > 0) glint(x,y,value > .9 ? 2 : 1,'#ffdcc5')
  }
  ctx.globalAlpha = .58 + .14 * sin(t * 5)
  glow(114, 136, 16, '#ffb42db5')
  ctx.globalAlpha = 1
}

function weatherLayer(t, weather) {
  ctx.save()
  if (weather === 'rain') {
    block(0,0,543,181,'#14234f55')
    for (let i=0; i<170; i++) {
      const speed = .46 + (i%7)*.046
      const phase = (t*speed + i*.61803) % 1
      const x = (i*173.419+51) % 602 - 48*phase
      const y = phase*197-9
      ctx.globalAlpha = .18+i%5*.06
      for (let j=0; j<2+(i%3); j++) block(x-j,y+3*j,1,3,'#b5d9ff')
    }
    // Expanding ellipses catch the light on the lake.
    for (let i=0; i<19; i++) {
      const age = (t*(.8+i%3*.24)+i*.383) % 1
      const x = 169+(i*67.31)%182, y = 105+(i*17.1)%21
      const r = 1+floor(age*7)
      ctx.globalAlpha = .64*(1-age)
      const color = x>212 && x<279 ? '#ffe1bd' : '#e5eaff'
      block(x-r,y,2,1,color)
      block(x+r-1,y,2,1,color)
      if (r>2) {
        block(x-r+2,y-1,r*2-3,1,color)
        block(x-r+2,y+1,r*2-3,1,color)
      }
    }
  } else if (weather === 'snow') {
    block(0,0,543,181,'#92b2e323')
    for (let i=0; i<155; i++) {
      const phase = (t*(.075+i%8*.009)+i*.382) % 1
      const x = (i*173.419)%581 - 19 + sin(t*.9+i*2.4)*14 + cos(phase*9+i)*5
      const y = phase*190-5
      ctx.globalAlpha = .35+i%6*.12
      if (i%11===0) glint(x,y,1,'#e0f3ff')
      else block(x,y,i%4 ? 1 : 2,i%4 ? 1 : 2,'#f4fcff')
    }
  } else if (weather === 'fireflies') {
    block(0,0,543,181,'#19083936')
    for (let i=0; i<42; i++) {
      const x = 14+(i*61.81)%520 + sin(t*.69+i)*13
      const y = 58+(i*47.2)%101 + cos(t*.85+i*.7)*9
      const pulse = .5+.5*sin(t*(1.3+i%5*.17)+i)
      // Dim as lights drift past the raccoon's face.
      const distance = Math.hypot((x-376)*.8, y-104)
      ctx.globalAlpha = (.18+.82*pulse) * min(1,max(0,(distance-18)/12))
      glow(x,y,5+pulse*5,i%3 ? '#e6ff53c4' : '#81ffc5c4')
      block(x,y,i%3 ? 1 : 2,2,'#fffebe')
      if (pulse>.94) glint(x,y,1,'#efff94')
    }
  }
  ctx.restore()
}

function landingLog(seconds) {
  // A short ballistic arc, then a spray of embers from the impact.
  const flight = seconds / .7
  if (flight <= 1) {
    const x = center + (1 - flight) * 84
    const y = floorY - 5 - 12 * (1 - flight) - 138 * flight * (1 - flight)
    const angle = .4 - .6 * flight + .3 * sin(PI * flight)
    const dx = Math.round(15 * cos(angle)), dy = Math.round(15 * sin(angle))
    ctx.globalAlpha = min(1, flight * 6)
    log(x + dx, y + dy, -2 * dx, -2 * dy, 3)
  } else {
    const dt = seconds - .7
    ctx.globalAlpha = max(0,1 - dt)
    for (let i = 0; i < 17; i++) {
      const rise = (75 + 48 * sin(i * 29)) * dt - 80 * dt * dt
      if (rise > 0) block(center + cos(i * 15) * 46 * dt, floorY - 8 - rise, 1, 2, '#ffe270')
    }
  }
  ctx.globalAlpha = 1
}

function heart(x, y) {
  const rows = ['0110110','1221221','1232221','1222221','0122210','0012100','0001000']
  rows.forEach((row, j) => Array.from(row).forEach((pixel,i) => {
    if (pixel !== '0') block(x + i * 2, y + j * 2, 2, 2, ['','#602038','#ff5b75','#ffe2b5'][pixel])
  }))
}

function draw(now) {
  const t = reduced ? 1 : now / 1000
  const bonus = (now - wonAt) / 1000
  const celebrating = bonus < 5
  const intensity = celebrating ? 1 : resting ? .12 : paused ? .05 : .39 + .61 * progress
  const stage = celebrating ? 4 : 1 + floor(min(.999, progress) * 4)
  const h = 20 + intensity * 33
  const w = 10 + intensity * 8
  ctx.clearRect(0,0,canvas.width,canvas.height)
  const weather = weatherMode === 'auto' ? cycle[floor(Date.now()/interval) % cycle.length] : weatherMode
  night(t,weather)
  weatherLayer(t,weather)
  const sinceToss = (now - tossedAt) / 1000
  pit(!reduced && sinceToss < .7 ? stage - 1 : stage)
  glow(center, floorY - 13, h * 1.6, '#ff6412b3')
  glow(center, floorY - 9, h, '#ff991866')
  drawCompanion(ctx,visitor,198,155,t,celebrating)
  flames(t,h,w,floorY - 2)
  log(center + 13, floorY + 4, -32, -7)
  log(center - 12, floorY + 5, 31, -8)
  for (let i = 0; i < 6 + 18 * intensity; i++) {
    const v = (t * (.43 + (i % 6) / 22) + i * .618) % 1
    const x = center + sin(i * 53) * w + sin(v * 8 + i) * v * 7
    const y = floorY - 6 - v * (h * 1.32 + (i % 4) * 6)
    ctx.globalAlpha = min(1, (1 - v) * 3)
    block(x,y,i % 3 ? 1 : 2,i % 3 ? 2 : 3, i % 2 ? '#ffaf30' : '#fff58d')
  }
  ctx.globalAlpha = 1
  if (sinceToss < 1.7 && !reduced) landingLog(sinceToss)
  if (celebrating) {
    heart(373, reduced ? 62 : 62 + 2 * sin(t * 4))
    for (let i = 0; i < 8; i++) {
      const a = i * PI / 4 + t * .45
      glint(328 + cos(a) * 11, 113 + sin(a) * 9, i % 2 ? 0 : 1, '#ffe787')
    }
  }
}

function render() {
  clearTimeout(tick)
  if (document.hidden) return
  draw(performance.now())
  if (!reduced) tick = setTimeout(render, 83)
  else if (weatherMode === 'auto') tick = setTimeout(render, interval - Date.now()%interval)
}

export function updateScene({ amount, idle, stopped, won, still, companion = 'none', weather = 'clear' }) {
  if (!idle && !stopped && !still && !resting && floor(amount * 4) > floor(progress * 4)) {
    tossedAt = performance.now()
  }
  const next = Math.min(1, Math.max(0, amount || 0))
  // In reduced-motion mode a static frame only needs repainting on a visible
  // change. Weather and celebration timers still trigger their own draws.
  if (still && reduced && !won && idle === resting && stopped === paused &&
      companion === visitor && weather === weatherMode && floor(next * 100) === floor(progress * 100)) return
  progress = next
  resting = idle
  paused = stopped
  visitor = companion
  weatherMode = weather
  if (won) wonAt = performance.now()
  if (won && still) setTimeout(render, 5100)
  if (reduced !== still || still || !tick) {
    reduced = still
    render()
  }
}
document.addEventListener('visibilitychange', render)
