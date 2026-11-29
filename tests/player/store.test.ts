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
it('metadata never blocks playback and local lyrics defeat late online results', async () => {
  const store = await import('../../src/features/player/store')
  store.initPlayer()
  store.setOnlineResolver(async () => 'https://music.example/audio')
  let finish!: (value: any) => void
  let signal!: AbortSignal
  store.setMetadataResolvers({
    lyrics: (_track, input) => {
      signal = input
      return new Promise((r) => {
        finish = r
      })
    },
    artwork: async () => {
      throw new Error('image failed')
    },
  })
  store.playTracks([{ ...local, source: 'kw' }])
  await vi.waitFor(() => expect(audio.src).toBe('https://music.example/audio'))
  store.setLocalLyrics('[00:01]local')
  expect(signal.aborted).toBe(true)
  finish({ lyric: '[00:01]online', tlyric: '', rlyric: '' })
  await vi.waitFor(() => expect(store.player.artworkError).toBe('image failed'))
  expect(store.player.lyric).toBe('[00:01]local')
  expect(store.player.error).toBe('')
})
it('new selection cancels old metadata and independent retry leaves audio intact', async () => {
  const store = await import('../../src/features/player/store')
  store.initPlayer()
  store.setOnlineResolver(async () => 'https://music.example/audio')
  let finish!: (value: any) => void
  let firstSignal!: AbortSignal
  let calls = 0
  store.setMetadataResolvers({
    lyrics: async (_track, signal) => {
      if (++calls === 1) {
        firstSignal = signal
        return new Promise((r) => {
          finish = r
        })
      }
      return { lyric: 'current', tlyric: 'translation', rlyric: '' }
    },
    artwork: vi
      .fn()
      .mockRejectedValueOnce(new Error('image failed'))
      .mockResolvedValue('data:image/png;base64,AA=='),
  })
  store.playTracks([
    { ...local, source: 'kw' },
    { ...local, source: 'kw', id: 'kw:2' },
  ])
  await vi.waitFor(() => expect(store.player.artworkError).toBe('image failed'))
  await store.playIndex(1)
  finish({ lyric: 'stale', tlyric: '', rlyric: '' })
  expect(firstSignal.aborted).toBe(true)
  await vi.waitFor(() => expect(store.player.lyric).toBe('current'))
  const playCount = audio.play.mock.calls.length
  await store.retryArtwork()
  expect(audio.play).toHaveBeenCalledTimes(playCount)
  expect(store.player.artwork).toContain('data:image/png')
  expect(store.player.error).toBe('')
})
it('manual lyrics survive replay of the same source track but clear on a different track', async () => {
  const store = await import('../../src/features/player/store')
  store.initPlayer()
  store.setOnlineResolver(async () => 'https://music.example/audio')
  const lyrics = vi.fn(async () => ({ lyric: 'online', tlyric: '', rlyric: '' }))
  store.setMetadataResolvers({ lyrics, artwork: async () => null })
  store.playTracks([
    { ...local, source: 'kw' },
    { ...local, source: 'kw', sourceId: '2' },
  ])
  await vi.waitFor(() => expect(store.player.lyric).toBe('online'))
  store.setLocalLyrics('manual')
  await store.playIndex(0)
  expect(store.player.lyric).toBe('manual')
  expect(lyrics).toHaveBeenCalledTimes(1)
  await store.playIndex(1)
  await vi.waitFor(() => expect(store.player.lyric).toBe('online'))
})
