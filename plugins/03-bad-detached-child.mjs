import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'demo-bad-detached-child'

const here = dirname(fileURLToPath(import.meta.url))
const worker = join(here, '03-child-writer.mjs')
const stateDir = join(here, '..', 'state')

export function apply(ctx) {
  const child = spawn(process.execPath, [worker], {
    cwd: dirname(worker),
    env: { ...process.env, CORDIS_DEMO_STATE_DIR: stateDir },
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  })

  child.unref()
  console.log(`[BAD-CHILD] spawned detached child pid=${child.pid}`)
  console.log('[BAD-CHILD] disable this plugin now; child-heartbeat.txt should keep growing for ~15s')

  // Track only the plugin lifecycle. The detached process is intentionally not
  // owned or killed by this disposer.
  ctx.effect(() => () => {
    console.log('[BAD-CHILD] plugin disposed; detached child was intentionally left running')
  })
}
