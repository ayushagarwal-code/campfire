'use strict'
const http = require('node:http')
const fs = require('node:fs/promises')
const path = require('node:path')

const root = path.join(__dirname, '../ui')
const mime = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.woff2':'font/woff2',
  '.svg':'image/svg+xml', '.png':'image/png', '.ogg':'audio/ogg' }

http.createServer(async (req, res) => {
  const pathname = req.url.split('?')[0]
  const relative = pathname === '/' ? 'index.html' : pathname.slice(1)
  const type = mime[path.extname(relative)]
  if (!type || !/^(assets\/)?[\w.-]+$/.test(relative) || !['HEAD','GET'].includes(req.method)) {
    res.writeHead(404).end()
    return
  }
  try {
    const bytes = await fs.readFile(path.join(root,relative))
    res.writeHead(200, {'Content-Type':type,'Content-Length':bytes.length,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'})
    res.end(bytes)
  } catch {
    res.writeHead(404).end()
  }
}).listen(3000,'0.0.0.0', () => console.log('Campfire preview on port 3000'))
