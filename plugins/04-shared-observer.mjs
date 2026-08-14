export const name = 'demo-shared-observer'

export function apply(ctx) {
  ctx.effect(() => {
    const timer = setInterval(() => {
      const value = globalThis.__CORDIS_DEMO_SHARED__
      console.log(`[OBSERVER] shared value = ${value === undefined ? '<unset>' : JSON.stringify(value)}`)
    }, 1000)
    timer.unref?.()
    return () => clearInterval(timer)
  })
}
