import { createServer } from 'node:http'
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const stateDir = join(here, 'state')
const logFile = join(stateDir, 'observer-events.txt')
mkdirSync(stateDir, { recursive: true })

function readEvents() {
  try {
    return readFileSync(logFile, 'utf8').trim().split(/\r?\n/).filter(Boolean)
  } catch {
    return []
  }
}

const server = createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/event') {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', chunk => { body += chunk })
    req.on('end', () => {
      appendFileSync(logFile, `${new Date().toISOString()} | ${body}\n`, 'utf8')
      const count = readEvents().length
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
      res.end(`recorded event #${count}`)
      console.log(`[observer] permanently recorded event #${count}: ${body}`)
    })
    return
  }

  const events = readEvents()
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  res.end(`<!doctype html><meta charset="utf-8"><title>External Observer</title>
    <h1>External observer has seen ${events.length} event(s)</h1>
    <p>Reload this page after enabling/disabling the plugin.</p>
    <pre>${events.join('\n').replaceAll('&','&amp;').replaceAll('<','&lt;')}</pre>`)
})

server.listen(31337, '127.0.0.1', () => {
  console.log('External observer: http://127.0.0.1:31337/')
  console.log('Ctrl+C to stop it.')
})
