import { beforeEach, afterEach, expect, it, vi } from 'vitest'
const bridge = vi.hoisted(() => ({ resolve: vi.fn(), revoke: vi.fn(async () => {}) }))
vi.mock('../../src/platform/desktop', () => ({
  resolveLocalUrl: bridge.resolve,
  revokeRemoteMedia: bridge.revoke,
}))
class FakeAudio {
  src = ''
  duration = 20
  currentTime = 0
  volume = 0.7
  play = vi.fn(async () => {})
  pause = vi.fn()
  load = vi.fn()
  addEventListener = vi.fn()
  removeAttribute(name: string) {
    if (name === 'src') this.src = ''
  }
}
let audio: FakeAudio
beforeEach(() => {
  vi.resetModules()
  bridge.resolve.mockReset()
  audio = new FakeAudio()
  vi.stubGlobal('Audio', function () {
    return audio
  })
})
afterEach(() => vi.unstubAllGlobals())
const local = {
  id: 'local:1',
  source: 'local' as const,
  sourceId: '1',
  localPath: '/a.wav',
  name: 'A',
  singer: '',
  album: '',
  duration: 20,
}
it('source changes do not invalidate a pending local resolution', async () => {
  let resolve!: (url: string) => void
  bridge.resolve.mockReturnValue(new Promise<string>((r) => (resolve = r)))
  const store = await import('../../src/features/player/store')
  store.initPlayer()
  store.playTracks([local])
  store.invalidateSourcePlayback()
  resolve('asset://a.wav')
  await vi.waitFor(() => expect(audio.src).toBe('asset://a.wav'))
})
it('source changes discard the old media URL and resolve again on play', async () => {
  const store = await import('../../src/features/player/store')
  const resolver = vi.fn(async () => 'http://127.0.0.1:1234/audio/old')
  store.initPlayer()
  store.setOnlineResolver(resolver)
  store.playTracks([{ ...local, source: 'kw', sourceId: '2' }])
  await vi.waitFor(() => expect(audio.src).toContain('/audio/old'))
  store.invalidateSourcePlayback()
  expect(audio.src).toBe('')
  expect(store.player.loading).toBe(false)
  await store.togglePlay()
  expect(resolver).toHaveBeenCalledTimes(2)
})
