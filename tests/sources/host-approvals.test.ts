import { beforeEach, expect, it, vi } from 'vitest'
const bridge = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: bridge.invoke }))
beforeEach(() => {
  vi.resetModules()
  bridge.invoke.mockReset()
})
it('grants a deduplicated snapshot and suppresses overlapping grants', async () => {
  const module = await import('../../src/features/sources/hostApprovals')
  let finish!: () => void
  bridge.invoke.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve
      }),
  )
  const pending = module.grantSourceHosts(['a.example.com', 'a.example.com'])
  expect(module.sourceHostApprovals.busy).toBe(true)
  expect(await module.grantSourceHosts(['b.example.com'])).toEqual([])
  finish()
  await pending
  expect(module.sourceHostApprovals.hosts).toEqual(['a.example.com'])
  expect(module.sourceHostApprovals.busy).toBe(false)
  expect(await module.grantSourceHosts(['a.example.com'])).toEqual([])
  expect(bridge.invoke).toHaveBeenCalledTimes(1)
  expect(bridge.invoke).toHaveBeenCalledWith('approve_source_hosts', { hosts: ['a.example.com'] })
})
it('retains approved state and releases busy on atomic rejection', async () => {
  const module = await import('../../src/features/sources/hostApprovals')
  bridge.invoke.mockRejectedValue(new Error('invalid host'))
  await expect(module.grantSourceHosts(['a.example.com'])).rejects.toThrow('invalid host')
  expect(module.sourceHostApprovals.hosts).toEqual([])
  expect(module.sourceHostApprovals.busy).toBe(false)
})
