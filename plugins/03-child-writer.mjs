import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const stateDir = process.env.CORDIS_DEMO_STATE_DIR
if (!stateDir) process.exit(2)

mkdirSync(stateDir, { recursive: true })
const file = join(stateDir, 'child-heartbeat.txt')

let n = 0
const timer = setInterval(() => {
  n += 1
  appendFileSync(file, `${new Date().toISOString()} child tick ${n}\n`, 'utf8')
  if (n >= 15) {
    clearInterval(timer)
    process.exit(0)
  }
}, 1000)
