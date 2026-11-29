import { it, expect } from 'vitest'
import { createDiscoveryController } from '../../src/features/discovery/controller'
it('clears old results and rejects late responses after a switch or cancel', async () => {
  const c = createDiscoveryController<string>()
  await c.run(async () => 'old')
  let finish!: (v: string) => void
  let signal!: AbortSignal
  const first = c.run((s) => {
    signal = s
    return new Promise((r) => (finish = r))
  })
  expect(c.state.value).toBeNull()
  const second = c.run(async () => 'new')
  expect(signal.aborted).toBe(true)
  await second
  finish('stale')
  await first
  expect(c.state.value).toBe('new')
  c.cancel()
  expect(c.state.value).toBeNull()
})
