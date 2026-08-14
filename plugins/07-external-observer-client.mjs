export const name = 'demo-external-observer-client'

export function apply(ctx) {
  const payload = `event emitted at ${new Date().toISOString()}`
  console.log('[EXTERNAL] sending one event to local observer at 127.0.0.1:31337')

  void fetch('http://127.0.0.1:31337/event', {
    method: 'POST',
    headers: { 'content-type': 'text/plain; charset=utf-8' },
    body: payload,
  }).then(async (res) => {
    console.log(`[EXTERNAL] observer replied ${res.status}: ${await res.text()}`)
  }).catch((error) => {
    console.log(`[EXTERNAL] observer not running: ${error?.message ?? error}`)
  })

  // This lifecycle marker does not cancel or compensate the POST. No disposer
  // can make an already-observed fact become "unobserved".
  ctx.effect(() => () => {
    console.log('[EXTERNAL] plugin disposed; the observer history was intentionally left intact')
  })
}
