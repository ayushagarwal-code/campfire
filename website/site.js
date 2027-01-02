import { drawCompanion } from './demo/companions.js'
import { updateScene } from './demo/scene.js'

const stars = document.querySelector('#starscape')
function drawSky() {
  const scale = 2
  stars.width = Math.ceil(stars.clientWidth / scale)
  stars.height = Math.ceil(stars.clientHeight / scale)
  const ctx = stars.getContext('2d')
  // A fixed pattern keeps the sky steady as a window is resized.
  let seed = 47
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const colors = ['#ffcca7','#f7e7df','#c4b6ff','#ad85ed']
  for (let i=0; i<stars.width*stars.height/750; i++) {
    const x = Math.floor(random()*stars.width)
    const y = Math.floor(random()*stars.height)
    const edge = Math.abs(x / stars.width - .5) > .29
    ctx.fillStyle = colors[i%colors.length]
    ctx.globalAlpha = (.24 + .58 * random()) * (edge ? 1 : .32)
    ctx.fillRect(x,y,1,1)
    if (edge && i%13 === 0) {
      ctx.fillRect(x-1,y,3,1)
      ctx.fillRect(x,y-2,1,5)
    }
  }
}
drawSky()
window.addEventListener('resize', drawSky)
for (const el of document.querySelectorAll('[data-friend]')) {
  drawCompanion(el.getContext('2d'),el.dataset.friend,32,54)
}

const motion = document.querySelector('#motion')
const dialog = document.querySelector('dialog')
const scene = document.querySelector('.scene')
const frame = dialog.querySelector('iframe')
const media = matchMedia('(prefers-reduced-motion: reduce)')
let paused = media.matches
let visible = true
let weather = 'clear'
function renderScene() {
  const label = paused ? 'Play animation' : 'Pause animation'
  motion.title = label
  motion.setAttribute('aria-label',label)
  motion.querySelector('use').setAttribute('href', paused ? '#play' : '#pause')
  updateScene({
    amount:.61, idle:false, stopped:false, won:false, companion:'fox', weather,
    still:paused || !visible || dialog.open
  })
}
media.addEventListener('change', () => { paused = media.matches; renderScene() })
motion.addEventListener('click', () => { paused = !paused; renderScene() })
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting
  renderScene()
}).observe(scene)
const buttons = document.querySelectorAll('[data-sky]')
for (const button of buttons) {
  button.addEventListener('click', () => {
    weather = button.dataset.sky
    for (const item of buttons) item.setAttribute('aria-pressed',String(button === item))
    renderScene()
  })
}
document.querySelector('.controls').hidden = false
renderScene()

const launch = document.querySelector('#try')
launch.addEventListener('click', event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  frame.src = launch.href
  dialog.showModal()
  renderScene()
})
dialog.querySelector('#dismiss').addEventListener('click', () => dialog.close())
dialog.addEventListener('close', () => {
  // Unload the demo to stop any sound, simulated transfers and rendering.
  frame.removeAttribute('src')
  renderScene()
})
