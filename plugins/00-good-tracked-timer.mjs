export const name = 'demo-good-tracked-timer'

export function apply(ctx) {
  console.log('[GOOD] loaded: timer is owned by ctx.effect()')

  ctx.effect(() => {
    let n = 0
    const timer = setInterval(() => {
      n += 1
      console.log(`[GOOD] tracked tick ${n}`)
    }, 1000)
    timer.unref?.()

    return () => {
      clearInterval(timer)
      console.log('[GOOD] disposer ran: tracked timer stopped')
    }
  })
}
