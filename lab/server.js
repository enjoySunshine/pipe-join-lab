'use strict'
// Tiny zero-dependency static server for the pipe-join lab.
// Serves the whole /workspace tree so the page is reachable at:
//   http://127.0.0.1:8123/lab/index.html   (primary)
//   http://127.0.0.1:8123/                 (redirects to /lab/index.html)
// Run: node lab/server.js [port]
const http = require('http')
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..') // /workspace
const PORT = Number(process.argv[2] || process.env.PORT || 8123)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
}

const send = (res, status, body, type) => {
  res.writeHead(status, { 'Content-Type': type || 'application/octet-stream', 'Cache-Control': 'no-store' })
  res.end(body)
}

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
    let pathname = decodeURIComponent(url.pathname)
    if (pathname === '/') {
      res.writeHead(302, { Location: '/lab/index.html' })
      res.end()
      return
    }
    // prevent path traversal
    const filePath = path.normalize(path.join(ROOT, pathname))
    if (!filePath.startsWith(ROOT)) {
      send(res, 403, 'Forbidden')
      return
    }
    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) {
        // friendly fallback for the lab page without trailing slash etc.
        send(res, 404, 'Not found: ' + pathname, 'text/plain; charset=utf-8')
        return
      }
      fs.readFile(filePath, (e, data) => {
        if (e) return send(res, 500, String(e), 'text/plain; charset=utf-8')
        send(res, 200, data, MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream')
      })
    })
  } catch (e) {
    send(res, 500, String(e), 'text/plain; charset=utf-8')
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`pipe-join-lab serving ${ROOT}`)
  console.log(`  page: http://127.0.0.1:${PORT}/lab/index.html`)
})
