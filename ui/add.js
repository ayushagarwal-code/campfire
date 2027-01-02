import { icon } from './icons.js'

const maxBytes = 512 * 1024
const year = 365 * 24 * 60 * 60 * 1000
const size = text => new TextEncoder().encode(text).length
const guidance = 'One direct link per line, up to 100 links.'
const tooLarge = 'Use a list of up to 512 KB.'

function parseLinks(text) {
  if (text.length > maxBytes || size(text) > maxBytes) return { error: tooLarge }
  const unique = new Set()
  let count = 0
  for (const [index, raw] of text.split(/\r\n?|\n/).entries()) {
    const line = raw.trim()
    if (!line) continue
    if (++count > 100) return { error: 'Add up to 100 links at once.' }
    try {
      if (line.length > 16384 || !/^https?:\/\//i.test(line) || /[\s\\\x00-\x1f\x7f]/u.test(line)) throw new TypeError()
      const url = new URL(line)
      url.hash = ''
      if (url.username || url.password || url.href.length > 16384) throw new TypeError()
      unique.add(url.href)
    } catch {
      return { error: 'Line ' + (index + 1) + ' needs one HTTP or HTTPS link without credentials or spaces.' }
    }
  }
  const links = [...unique]
  if (size(links.join('\n')) > maxBytes) return { error: tooLarge }
  return { links, repeats: count - links.length }
}

// datetime-local expects wall clock fields, including the offset on the chosen date.
function localDate(ms) {
  const date = new Date(ms)
  return new Date(ms - date.getTimezoneOffset() * 60000).toISOString().slice(0,16)
}

export function setupAdd({ getState, invoke, inspect, onAdded, toast }) {
  const dialog = document.getElementById('add')
  const $ = selector => dialog.querySelector(selector)
  const link = $('#link')
  const summary = $('#linkSummary')
  const file = $('#importFile')
  const later = $('#scheduleLater')
  const time = $('#startAt')
  const allow = $('#allowDuplicates')
  const submit = $('[type=submit]')
  const error = $('#addError')
  let editing, timer, busy = false, revision = 0

  function resetError() {
    error.textContent = ''
    for (const control of [link, time]) control.removeAttribute('aria-invalid')
  }

  function fail(message, control) {
    error.textContent = message
    if (control) {
      control.setAttribute('aria-invalid','true')
      control.focus()
    }
    error.scrollIntoView({ block:'nearest' })
  }

  function showSummary(parsed, duplicates = 0) {
    const { links, error, repeats } = parsed
    const parts = []
    if (links?.length) parts.push(links.length + (links.length === 1 ? ' link' : ' links'))
    if (repeats) parts.push(repeats + (repeats === 1 ? ' repeat skipped' : ' repeats skipped'))
    if (duplicates) parts.push(duplicates + ' already active')
    summary.classList.toggle('warning', Boolean(error || duplicates || repeats))
    summary.textContent = error || parts.join(' · ') || guidance
    $('#duplicateRow').hidden = !duplicates
    if (!duplicates) allow.checked = false
  }

  function changed() {
    resetError()
    clearTimeout(timer)
    const version = ++revision
    const parsed = parseLinks(link.value)
    showSummary(parsed)
    if (!parsed.links?.length) return
    timer = setTimeout(async () => {
      try {
        const { duplicates } = await inspect(parsed.links)
        if (version === revision) showSummary(parsed, duplicates)
      } catch { /* Submit retries the check and reports a persistent failure. */ }
    }, 180)
  }

  function updateSchedule() {
    resetError()
    $('#scheduleTime').hidden = !later.checked
    time.disabled = !later.checked
    $('#submitIcon').innerHTML = icon(editing ? 'check' : later.checked ? 'clock' : 'download')
    $('#submitText').textContent = editing ? 'Save changes' : later.checked ? 'Schedule' : 'Start download'
  }

  async function open(text, item) {
    if (document.querySelector('dialog[open]') || busy) return
    if (getState()?.mini && !await invoke('mini')) return
    if (document.querySelector('dialog[open]')) return
    editing = item
    $('#newLinks').hidden = link.disabled = !!item
    $('#editingFile').hidden = !item
    $('#editingFile').textContent = item?.name || ''
    $('#addTitle').textContent = item ? 'Edit schedule' : 'New download'
    $('#categoryHint').hidden = !getState()?.organize
    link.value = text
    later.checked = !!item
    const now = Date.now()
    time.min = localDate(now)
    time.max = localDate(now + year)
    time.value = localDate(item?.startAt ?? now + 3600000)
    changed()
    updateSchedule()
    dialog.showModal()
    dialog.scrollTop = 0
    const focus = item ? time : link
    focus.focus()
  }

  dialog.addEventListener('close', () => {
    if (dialog.open) return
    clearTimeout(timer)
    revision++
    link.value = file.value = ''
    editing = undefined
  })
  link.oninput = changed
  link.onkeydown = event => {
    if (event.ctrlKey && event.key === 'Enter') {
      event.preventDefault()
      $('form').requestSubmit()
    }
  }
  later.onchange = updateSchedule
  time.oninput = allow.onchange = resetError
  $('#example').onclick = () => {
    link.value = 'https://example.com/Pine-trail.zip'
    changed()
    link.focus()
  }
  $('#importLinks').onclick = () => file.click()
  file.onchange = async () => {
    const selected = file.files[0]
    file.value = ''
    if (!selected) return
    if (!/\.txt$/i.test(selected.name)) return fail('Choose a plain text file ending in .txt.')
    if (selected.size > maxBytes) return fail(tooLarge)
    const version = revision
    try {
      const text = new TextDecoder('utf-8',{ fatal:true }).decode(await selected.arrayBuffer())
      if (version !== revision || !dialog.open) return
      const combined = [link.value.trimEnd(), text].filter(Boolean).join('\n')
      if (size(combined) > maxBytes) return fail(tooLarge)
      if (!text.trim()) return fail('The selected file is empty.')
      link.value = combined
      changed()
      link.focus()
    } catch {
      if (version === revision) fail('Could not read this file. Choose a UTF-8 text file.')
    }
  }

  $('form').onsubmit = async event => {
    event.preventDefault()
    if (busy) return
    resetError()
    const startAt = later.checked ? new Date(time.value).getTime() : 0
    if (later.checked && (!Number.isFinite(startAt) || startAt <= Date.now() ||
        startAt > Date.now() + year || localDate(startAt) !== time.value)) {
      return fail('Choose a future local time within the next 365 days.', time)
    }
    busy = submit.disabled = true
    clearTimeout(timer)
    const version = ++revision
    try {
      if (editing) {
        if (await invoke('reschedule',{ id:editing.id, startAt })) dialog.close()
        return
      }
      const parsed = parseLinks(link.value)
      const { links } = parsed
      if (!links?.length) return fail(parsed.error || 'Paste at least one direct HTTP or HTTPS link.', link)
      const { duplicates } = await inspect(links)
      if (version !== revision || !dialog.open) return
      showSummary(parsed, duplicates)
      if (duplicates === links.length && !allow.checked) {
        fail('All links are already active. Enable duplicates to add them again.')
        allow.focus()
        return
      }
      const allowDuplicates = allow.checked
      if (await invoke('addBatch',{ links, startAt, allowDuplicates })) {
        const skipped = parsed.repeats + (getState().batch?.skipped ?? (allowDuplicates ? 0 : duplicates))
        dialog.close()
        onAdded()
        if (skipped) toast('Skipped ' + skipped + (skipped === 1 ? ' duplicate link.' : ' duplicate links.'))
      }
    } catch {
      if (version === revision) fail('Could not check these links. Please try again.')
    } finally {
      busy = submit.disabled = false
    }
  }

  const newDownload = (text = '') => open(text)
  newDownload.reschedule = item => open('', item)
  return newDownload
}
