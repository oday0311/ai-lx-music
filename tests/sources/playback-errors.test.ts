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
