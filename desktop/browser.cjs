'use strict'

const { randomBytes } = require('node:crypto')
const { once } = require('node:events')
const fs = require('node:fs/promises')
const net = require('node:net')
const path = require('node:path')

const maxFrame = 64 * 1024

function encode(message) {
  const body = Buffer.from(JSON.stringify(message))
  const header = Buffer.alloc(4)
  header.writeUInt32LE(body.length)
  return Buffer.concat([header, body])
}

// Each native port can offer exactly one download. A tentative request cannot
// appear in the UI or publish a file until the browser confirms it is paused.
function handlePort(socket, { manager, canAccept, prepareFolder, version, onAccepted, timeout = 8000 }) {
  let phase = 'new'
  let reservation, jobId
  let bytes = Buffer.alloc(0)
  const controller = new AbortController()
  const timer = setTimeout(decline, timeout)
  timer.unref()

  function discard() {
    clearTimeout(timer)
    if (phase === 'accepted' || phase === 'closed') return
    phase = 'closed'
    controller.abort()
    if (reservation) reservation.abort().catch(() => {})
  }
  function decline() {
    if (phase === 'accepted' || phase === 'closed') return
    discard()
    if (socket.writable) socket.end(encode({ type: 'fallback' }))
  }
  async function message(data) {
    if (!data || typeof data !== 'object' || phase === 'closed') return decline()
    if (phase === 'accepted') {
      if (data.type === 'abort') manager.cancel(jobId)
      socket.end()
      return
    }
    if (!canAccept()) return decline()
    if (phase === 'new' && data.type === 'ping') {
      discard()
      socket.end(encode({ type: 'pong', version }))
      return
    }
    if (phase === 'new' && data.type === 'offer') {
      const { url, filename, total, mime } = data
      if (typeof url !== 'string' || url.length > 16384 ||
          typeof filename !== 'string' || filename.length > 1024 ||
          typeof mime !== 'string' || mime.length > 256 ||
          !Number.isSafeInteger(total) || total < -1) return decline()
      phase = 'checking'
      await prepareFolder()
      if (controller.signal.aborted || !canAccept()) return decline()
      const prepared = await manager.prepareBrowser({ url, filename, total, mime }, { signal: controller.signal })
      if (controller.signal.aborted || !canAccept() || !socket.writable) {
        await prepared.abort()
        return decline()
      }
      reservation = prepared
      phase = 'ready'
      socket.write(encode({ type: 'ready' }))
      return
    }
    if (phase === 'ready' && data.type === 'commit' && socket.writable) {
      jobId = reservation.commit()
      phase = 'accepted'
      clearTimeout(timer)
      socket.write(encode({ type: 'accepted' }), error => {
        if (error) manager.cancel(jobId)
      })
      socket.setTimeout(3000)
      onAccepted?.()
      return
    }
    decline()
  }
  socket.on('data', chunk => {
    if (chunk.length + bytes.length > maxFrame + 4) return decline()
    bytes = Buffer.concat([bytes, chunk])
    while (bytes.length >= 4) {
      const size = bytes.readUInt32LE()
      if (!size || size > maxFrame) return decline()
      if (bytes.length < size + 4) break
      const body = bytes.subarray(4, size + 4)
      bytes = bytes.subarray(size + 4)
      try { message(JSON.parse(body.toString('utf8'))).catch(decline) }
      catch { return decline() }
    }
  })
  socket.setTimeout(timeout + 1000, () => socket.destroy())
  socket.on('error', () => socket.destroy())
  socket.on('end', discard)
  socket.on('close', discard)
}

// A random pipe name in the current user's private profile avoids a listening
// web server and lets the helper rediscover Campfire after every restart.
async function listenBrowser(profile, options) {
  const token = randomBytes(32).toString('hex')
  const endpoint = process.platform === 'win32'
    ? '\\\\.\\pipe\\campfire-' + token
    : path.join(profile, 'campfire-' + token.slice(0, 16) + '.sock')
  const session = path.join(profile, 'browser-session')
  const ports = new Set()
  const server = net.createServer(socket => {
    ports.add(socket)
    socket.once('close', () => ports.delete(socket))
    handlePort(socket, options)
  })
  server.maxConnections = 16
  server.listen(endpoint)
  await once(server, 'listening')
  server.on('error', () => server.close())
  try {
    await fs.writeFile(session + '.tmp', token, { mode: 0o600 })
    await fs.rename(session + '.tmp', session)
  } catch (error) {
    server.close()
    throw error
  }
  return {
    endpoint,
    close() {
      for (const socket of ports) socket.destroy()
      server.close()
      // Keep a stale, unreachable identifier until the next launch overwrites it.
      // This avoids removing a concurrent new instance's session file.
    }
  }
}

module.exports = { listenBrowser, handlePort, encode }
