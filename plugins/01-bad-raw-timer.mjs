export const name = 'demo-bad-raw-timer'

export function apply(ctx) {
  console.log('[BAD-TIMER] loaded: using raw setInterval(), Cordis does not own it')

  let n = 0
  const timer = setInterval(() => {
    n += 1
    console.log(`[BAD-TIMER] raw tick ${n} (still alive even if plugin is disabled)`)
    if (n >= 30) {
      clearInterval(timer)
      console.log('[BAD-TIMER] self-stopped after 30 ticks for safety')
    }
  }, 1000)

  // Do not keep the whole dsh process alive just because this demo leaked a timer.
  timer.unref?.()

  // Track only a lifecycle marker. The raw timer above is intentionally not
  // returned from this effect, so unloading the plugin cannot clear it.
  ctx.effect(() => () => {
    console.log('[BAD-TIMER] plugin disposed; raw timer was intentionally left running')
  })
}
