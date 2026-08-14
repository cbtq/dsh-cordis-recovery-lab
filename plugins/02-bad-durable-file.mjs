import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'demo-bad-durable-file'

const here = dirname(fileURLToPath(import.meta.url))
const stateDir = join(here, '..', 'state')
const ledger = join(stateDir, 'durable-ledger.txt')

export function apply(ctx) {
  mkdirSync(stateDir, { recursive: true })
  const line = `${new Date().toISOString()} plugin loaded and wrote this line\n`
  appendFileSync(ledger, line, 'utf8')

  console.log('[BAD-FILE] appended a durable line to:')
  console.log(`[BAD-FILE] ${ledger}`)
  console.log('[BAD-FILE] disabling the plugin cannot make that historical write disappear automatically')

  // This disposer is only an unload marker, not compensation. Even if we tried to truncate the file on unload,
  // concurrent writers / external readers would make "restore the old world" non-trivial.
  ctx.effect(() => () => {
    console.log('[BAD-FILE] plugin disposed; durable line was intentionally left in place')
  })
}
