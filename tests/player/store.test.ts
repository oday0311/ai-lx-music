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
  listeners = new Map<string, () => void>()
  addEventListener = (name: string, callback: () => void) => {
    this.listeners.set(name, callback)
  }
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

it('does not try empty media while an online URL is loading', async () => {
  const store = await import('../../src/features/player/store')
  store.initPlayer()
  store.setOnlineResolver(() => new Promise(() => {}))
  store.playTracks([{ ...local, source: 'kw' }])
  audio.play.mockImplementation(async () => {
    throw new Error('empty media')
  })
  await store.togglePlay()
  expect(store.player.loading).toBe(true)
  expect(store.player.error).toBe('')
})
it('clears playing at the end of a sequential queue', async () => {
  const store = await import('../../src/features/player/store')
  store.initPlayer()
  bridge.resolve.mockResolvedValue('asset://a.wav')
  store.playTracks([local])
  await vi.waitFor(() => expect(audio.src).toBe('asset://a.wav'))
  audio.listeners.get('playing')!()
  audio.listeners.get('ended')!()
  expect(store.player.playing).toBe(false)
  expect(store.player.loading).toBe(false)
})
it('late online resolutions cannot replace the current track and release their URL', async () => {
  const store = await import('../../src/features/player/store')
  store.initPlayer()
  let finish!: (url: string) => void
  store.setOnlineResolver(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  store.playTracks([{ ...local, source: 'kw' }, local])
  bridge.resolve.mockResolvedValue('asset://current.wav')
  await store.playIndex(1)
  finish('http://127.0.0.1/audio/stale')
  await vi.waitFor(() => expect(bridge.revoke).toHaveBeenCalledWith('http://127.0.0.1/audio/stale'))
  expect(audio.src).toBe('asset://current.wav')
  expect(store.player.index).toBe(1)
  expect(store.player.error).toBe('')
})
it('retry resolves a fresh URL after a playback failure', async () => {
  const store = await import('../../src/features/player/store')
  store.initPlayer()
  let attempt = 0
  store.setOnlineResolver(async () => `http://127.0.0.1/audio/${++attempt}`)
  store.playTracks([{ ...local, source: 'kw' }])
  await vi.waitFor(() => expect(audio.src).toContain('/audio/1'))
  audio.listeners.get('error')!()
  await store.togglePlay()
  expect(audio.src).toContain('/audio/2')
  expect(store.player.error).toBe('')
})
it('an old play rejection cannot overwrite a new track state', async () => {
  const store = await import('../../src/features/player/store')
  store.initPlayer()
  bridge.resolve.mockResolvedValue('asset://a.wav')
  let reject!: (error: Error) => void
  audio.play.mockImplementationOnce(
    () =>
      new Promise((_, r) => {
        reject = r
      }),
  )
  store.playTracks([local, { ...local, id: 'local:2', sourceId: '2' }])
  await vi.waitFor(() => expect(reject).toBeDefined())
  await store.playIndex(1)
  audio.listeners.get('playing')!()
  reject(new Error('old play failed'))
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(store.player.index).toBe(1)
  expect(store.player.playing).toBe(true)
  expect(store.player.error).toBe('')
})

it('a late resume rejection cannot set an error on a newer track', async () => {
  const store = await import('../../src/features/player/store')
  store.initPlayer()
  bridge.resolve.mockResolvedValue('asset://a.wav')
  store.playTracks([local, { ...local, id: 'local:2', sourceId: '2' }])
  await vi.waitFor(() => expect(audio.src).toBe('asset://a.wav'))
  audio.listeners.get('playing')!()
  audio.listeners.get('pause')!()
  let reject!: (error: Error) => void
  audio.play.mockImplementationOnce(
    () =>
      new Promise((_, r) => {
        reject = r
      }),
  )
  const resume = store.togglePlay()
  await store.playIndex(1)
  audio.listeners.get('playing')!()
  reject(new Error('old resume failed'))
  await resume
  expect(store.player.index).toBe(1)
  expect(store.player.playing).toBe(true)
  expect(store.player.error).toBe('')
})
