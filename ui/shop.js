import { visitors, skies, badges } from './camp.mjs'
import { drawCompanion } from './companions.js'
import { icon, mallow } from './icons.js'
import { bytes } from './list.js'

const $ = selector => document.querySelector(selector)
const panels = ['shop','awards','stats']
function select(section) {
  for (const name of panels) {
    $('#' + name).hidden = section !== name
    $('#campTabs [data-section="' + name + '"]').setAttribute('aria-pressed', String(section === name))
  }
  $('#collection').scrollTop = 0
}

function showStats({stats,owned}) {
  const records = [
    ['Files downloaded',stats.files.toLocaleString()],['Total downloaded',bytes(stats.bytes)],
    ['Largest file',bytes(stats.largest)],['From your browser',stats.browser.toLocaleString()],
    ['Automatic recoveries',stats.retried.toLocaleString()],['Companions',owned.length + ' / ' + visitors.length]
  ]
  $('#statGrid').innerHTML = records.map(([key,value]) =>
    '<div><b>' + value + '</b><span>' + key + '</span></div>').join('')
}

function showBadges(camp) {
  const entries = badges(camp)
  $('#badgeCount').textContent = entries.filter(b => b.earned).length + ' of ' + entries.length + ' earned'
  $('#badgeList').innerHTML = entries.map(b => {
    const progress = b.target === 100000000 ? bytes(b.value) : b.value + ' / ' + b.target
    return '<div class="badgeRow ' + (b.earned ? 'unlocked' : '') + '"><div>' + icon(b.icon) +
      '</div><span><strong>' + b.name + '</strong><small>' + b.description +
      '</small></span><b>' + (b.earned ? icon('check') : progress) + '</b></div>'
  }).join('')
}

export function setupCamp(invoke, toast) {
  const dialog = $('#collection')
  let latest, key, busy = false
  for (const button of document.querySelectorAll('#campTabs button')) button.onclick = () => select(button.dataset.section)
  for (const {id,name,animal,price} of visitors) {
    const card = document.createElement('section')
    card.className = 'visitor'
    card.innerHTML = '<canvas width="64" height="60" aria-hidden="true"></canvas><div><b>' +
      name + '</b><small>' + animal + '</small></div><button data-visitor="' + id + '"></button>'
    drawCompanion(card.querySelector('canvas').getContext('2d'),id,32,55)
    const button = card.querySelector('button')
    button.onclick = async () => {
      if (busy) return
      const owned = latest.camp.owned.includes(id)
      if (latest.camp.companion === id) return
      if (!owned && latest.marshmallows < price) {
        const needed = price - latest.marshmallows
        return toast('Finish ' + needed + ' more download' + (needed === 1 ? '' : 's') + ' to unlock ' + name + '.')
      }
      busy = true
      if (await invoke(owned ? 'companion' : 'unlock',id)) toast(name + ' joined your campsite.')
      busy = false
    }
    $('#visitors').append(card)
  }
  $('#solo').onclick = () => invoke('companion','none')
  for (const [id,label] of Object.entries(skies)) {
    const button = document.createElement('button')
    button.dataset.sky = id
    button.textContent = label
    button.onclick = () => invoke('weather',id)
    $('#weather').append(button)
  }

  function draw(state) {
    latest = state
    const {camp,marshmallows} = state
    const next = JSON.stringify([camp,marshmallows])
    if (key === next) return
    key = next
    $('#balance').textContent = marshmallows.toLocaleString()
    $('#solo').hidden = camp.companion === 'none'
    for (const {id,name,price} of visitors) {
      const button = document.querySelector('[data-visitor="' + id + '"]')
      const visiting = id === camp.companion
      const owned = camp.owned.includes(id)
      button.classList.toggle('affordable', !owned && marshmallows >= price)
      button.setAttribute('aria-pressed', String(visiting))
      button.innerHTML = visiting ? icon('check') + 'At camp' : owned ? 'Invite' : 'Unlock ' + mallow + price
      const label = visiting ? name + ' is at camp' : owned ? 'Invite ' + name :
        'Unlock ' + name + ' for ' + price + ' marshmallow' + (price === 1 ? '' : 's')
      button.setAttribute('aria-label', label)
      button.title = label
    }
    for (const button of $('#weather').children) {
      button.setAttribute('aria-pressed', String(button.dataset.sky === camp.weather))
    }
    $('#skyHint').textContent = camp.weather === 'auto' ?
      'Weather changes every few minutes. No location access needed.' : 'Choose Changing for a different sky every few minutes.'
    showStats(camp)
    showBadges(camp)
  }
  function open() {
    select('shop')
    dialog.showModal()
  }
  return { draw, open }
}
