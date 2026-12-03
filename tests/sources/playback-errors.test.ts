import { beforeEach, afterEach, expect, it, vi } from 'vitest'
const bridge = vi.hoisted(() => ({
  invoke: vi.fn(async () => null),
  register: vi.fn(async () => 'http://127.0.0.1/audio/token'),
  runtime: {
    manifest: { sources: {} },
    resolve: vi.fn(),
    onHostApproval: (_host: string) => {},
    onStopped: () => {},
    dispose: vi.fn(),
  },
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke: bridge.invoke }))
vi.mock('../../src/features/sources/runtime', () => ({ sourceRuntime: bridge.runtime }))
vi.mock('../../src/platform/desktop', () => ({
  native: false,
  loadScript: async () => null,
  saveScript: async () => {},
  resolveLocalUrl: async () => '',
  registerRemoteMedia: bridge.register,
  revokeRemoteMedia: async () => {},
}))
class AudioBoundary {
  src = ''
  addEventListener() {}
  pause() {}
  load() {}
  removeAttribute() {
    this.src = ''
  }
}
beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  bridge.register.mockResolvedValue('http://127.0.0.1/audio/token')
  vi.stubGlobal('Audio', AudioBoundary)
})
afterEach(() => vi.unstubAllGlobals())
async function play() {
  const store = await import('../../src/features/player/store')
  const { sources } = await import('../../src/features/sources/store')
  store.setMetadataResolvers({ lyrics: async () => null, artwork: async () => null })
  sources.active = true
  store.initPlayer()
  store.player.queue = [
    { id: 'kw:1', source: 'kw', sourceId: '1', name: 'A', singer: 'B', album: '', duration: 20 },
  ]
  await store.playIndex(0)
  return { store, sources }
}
it('preserves a script error but exposes pending domain authorization and the settings path', async () => {
  bridge.runtime.resolve.mockImplementation(async () => {
    bridge.runtime.onHostApproval('c.wwwweb.top')
    throw new Error('没有可用候选：接口已停用或冷却中')
  })
  const { store, sources } = await play()
  expect(sources.pendingHosts).toEqual(['c.wwwweb.top'])
  expect(store.player.error).toContain('授权')
  expect(store.player.error).toContain('设置')
  expect(store.player.error).toContain('音源')
  expect(store.player.error).toContain('没有可用候选')
  expect(bridge.invoke).not.toHaveBeenCalledWith('approve_source_host', expect.anything())
})
it('explains a script cooldown without claiming a domain is blocked when none is pending', async () => {
  bridge.runtime.resolve.mockRejectedValue(new Error('没有可用候选：接口已停用或冷却中'))
  const { store, sources } = await play()
  expect(sources.pendingHosts).toHaveLength(0)
  expect(store.player.error).toContain('音源')
  expect(store.player.error).toContain('冷却')
  expect(store.player.error).toContain('设置')
  expect(store.player.error).not.toContain('域名等待授权')
})
it('keeps unrelated source failures unchanged', async () => {
  bridge.runtime.resolve.mockRejectedValue(new Error('歌曲缺少平台 ID'))
  const { store } = await play()
  expect(store.player.error).toBe('歌曲缺少平台 ID')
})
it('surfaces authorization required during the native media URL check', async () => {
  bridge.runtime.resolve.mockResolvedValue('https://example.com/audio')
  bridge.register.mockRejectedValue({ code: 'FAKE_IP_HOST', message: 'media.example.com' })
  const { store, sources } = await play()
  expect(sources.pendingHosts).toEqual(['media.example.com'])
  expect(store.player.error).toContain('授权')
  expect(store.player.error).toContain('音源')
})

it('bulk approval removes only its snapshot and reactivates the current source once', async () => {
  const store = await import('../../src/features/sources/store')
  const approvals = await import('../../src/features/sources/hostApprovals')
  const runtime = bridge.runtime as typeof bridge.runtime & { load: ReturnType<typeof vi.fn> }
  runtime.load = vi.fn(async () => ({ sources: {} }))
  store.sources.script = 'script'
  store.sources.pendingHosts = ['one.example.com', 'two.example.com']
  let finish!: () => void
  bridge.invoke.mockImplementationOnce(
    () =>
      new Promise<null>((resolve) => {
        finish = () => resolve(null)
      }),
  )
  const granting = store.approveHosts(['one.example.com', 'two.example.com', 'test.example.com'])
  store.sources.pendingHosts.push('new.example.com')
  await expect(store.replaceSource('replacement')).rejects.toThrow('正在授权')
  finish()
  await granting
  expect(store.sources.pendingHosts).toEqual(['new.example.com'])
  expect(runtime.load).toHaveBeenCalledTimes(1)
  expect(runtime.load).toHaveBeenCalledWith('script')
  expect(approvals.sourceHostApprovals.hosts).toContain('test.example.com')
})
it('failed approval retains pending hosts and the backend error', async () => {
  const store = await import('../../src/features/sources/store')
  store.sources.pendingHosts = ['one.example.com']
  bridge.invoke.mockRejectedValueOnce(new Error('batch rejected'))
  await store.approveHosts(['one.example.com'])
  expect(store.sources.pendingHosts).toEqual(['one.example.com'])
  expect(store.sources.error).toBe('batch rejected')
})
it('benchmark-only grants clear matching playback pending without activating a source', async () => {
  const store = await import('../../src/features/sources/store')
  const approvals = await import('../../src/features/sources/hostApprovals')
  store.sources.pendingHosts = ['one.example.com', 'new.example.com']
  await approvals.grantSourceHosts(['one.example.com'])
  expect(store.sources.pendingHosts).toEqual(['new.example.com'])
  expect(store.sources.active).toBe(false)
})
it('retains session grants when clearing native hosts fails', async () => {
  const store = await import('../../src/features/sources/store')
  const approvals = await import('../../src/features/sources/hostApprovals')
  approvals.sourceHostApprovals.hosts = ['one.example.com']
  bridge.invoke.mockRejectedValueOnce(new Error('clear failed'))
  await expect(store.replaceSource('new')).rejects.toThrow('clear failed')
  expect(approvals.sourceHostApprovals.hosts).toEqual(['one.example.com'])
})
it('reactivates once when a batched benchmark host becomes playback pending during approval', async () => {
  const store = await import('../../src/features/sources/store')
  const runtime = bridge.runtime as typeof bridge.runtime & { load: ReturnType<typeof vi.fn> }
  runtime.load = vi.fn(async () => ({ sources: {} }))
  store.sources.script = 'current script'
  store.sources.pendingHosts = []
  let finish!: () => void
  bridge.invoke.mockImplementationOnce(
    () =>
      new Promise<null>((resolve) => {
        finish = () => resolve(null)
      }),
  )
  const granting = store.approveHosts(['benchmark.example.com'])
  bridge.runtime.onHostApproval('benchmark.example.com')
  bridge.runtime.onHostApproval('later.example.com')
  finish()
  await granting
  expect(runtime.load).toHaveBeenCalledTimes(1)
  expect(runtime.load).toHaveBeenCalledWith('current script')
  expect(store.sources.pendingHosts).toEqual(['later.example.com'])
})
