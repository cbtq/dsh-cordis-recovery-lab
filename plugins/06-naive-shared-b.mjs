export const name = 'demo-naive-shared-b'

export function apply(ctx) {
  ctx.effect(() => {
    const hadOld = Object.prototype.hasOwnProperty.call(globalThis, '__CORDIS_DEMO_SHARED__')
    const old = globalThis.__CORDIS_DEMO_SHARED__

    globalThis.__CORDIS_DEMO_SHARED__ = 'B'
    console.log(`[B] set shared value to B; remembered old=${hadOld ? JSON.stringify(old) : '<unset>'}`)

    return () => {
      if (hadOld) globalThis.__CORDIS_DEMO_SHARED__ = old
      else delete globalThis.__CORDIS_DEMO_SHARED__
      console.log(`[B] disposer restored its remembered old value (${hadOld ? JSON.stringify(old) : '<unset>'})`)
    }
  })
}
