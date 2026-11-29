import { afterEach, expect, it, vi } from 'vitest'
vi.mock('../../src/features/sources/source.worker?worker&url', () => ({ default: '/worker.js' }))
vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: () => 'source-sandbox://localhost/index.html',
  invoke: vi.fn(async () => null),
}))
import { SourceRuntime } from '../../src/features/sources/runtime'
const runtimes: SourceRuntime[] = []
afterEach(() => {
  for (const runtime of runtimes) runtime.dispose()
  runtimes.length = 0
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
async function boot(runtime: SourceRuntime) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, text: async () => '/* worker */' })),
  )
  const init = runtime.load('// @name Contract source')
  await vi.waitFor(() => expect(document.querySelector('iframe')).not.toBeNull())
  const frame = document.querySelector('iframe')!
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
  const post = vi.spyOn(frame.contentWindow!, 'postMessage')
  window.dispatchEvent(
    new MessageEvent('message', { source: frame.contentWindow, data: { kind: 'sandbox-ready' } }),
  )
  const start = post.mock.calls[0][0] as any
  return { init, frame, start, post }
}
it('initializes only from the sandbox window and resolves a request', async () => {
  const runtime = new SourceRuntime()
  runtimes.push(runtime)
  const { init, frame, start, post } = await boot(runtime)
  window.dispatchEvent(
    new MessageEvent('message', {
      source: frame.contentWindow,
      data: {
        token: start.token,
        message: {
          kind: 'inited',
          data: { sources: { kw: { type: 'music', actions: ['musicUrl'], qualitys: ['128k'] } } },
        },
      },
    }),
  )
  expect((await init).sources.kw?.qualitys).toEqual(['128k'])
  const pending = runtime.resolve(
    { id: 'kw:1', source: 'kw', sourceId: '1', name: 'A', singer: 'B', album: '', duration: 0 },
    '128k',
  )
  const request = (post.mock.calls.at(-1)![0] as any).message
  window.dispatchEvent(
    new MessageEvent('message', {
      source: frame.contentWindow,
      data: {
        token: start.token,
        message: { kind: 'response', id: request.id, value: 'https://example.com/a.mp3' },
      },
    }),
  )
  await expect(pending).resolves.toBe('https://example.com/a.mp3')
})
it('rejects initialization timeout and removes the sandbox', async () => {
  vi.useFakeTimers()
  const runtime = new SourceRuntime()
  runtimes.push(runtime)
  const { init } = await boot(runtime)
  const rejected = expect(init).rejects.toThrow('超时')
  await vi.advanceTimersByTimeAsync(5001)
  await rejected
  expect(document.querySelector('iframe')).toBeNull()
})
it('dispose rejects initialization rather than leaving it hanging', async () => {
  const runtime = new SourceRuntime()
  runtimes.push(runtime)
  const { init } = await boot(runtime)
  const rejected = expect(init).rejects.toThrow('停用')
  runtime.dispose()
  await rejected
  expect(document.querySelector('iframe')).toBeNull()
})
it('metadata validates responses, requires declared actions, and abort preserves audio runtime', async () => {
  const runtime = new SourceRuntime()
  runtimes.push(runtime)
  const { init, frame, start, post } = await boot(runtime)
  const receive = (message: unknown) =>
    window.dispatchEvent(
      new MessageEvent('message', {
        source: frame.contentWindow,
        data: { token: start.token, message },
      }),
    )
  receive({
    kind: 'inited',
    data: {
      sources: { kw: { type: 'music', actions: ['musicUrl', 'lyric'], qualitys: ['128k'] } },
    },
  })
  await init
  const track = {
    id: 'kw:1',
    source: 'kw' as const,
    sourceId: '1',
    name: 'A',
    singer: 'B',
    album: '',
    duration: 0,
    sourceData: { songmid: 'original' },
  }
  await expect(runtime.getPicture(track)).rejects.toThrow('未声明')
  const controller = new AbortController()
  const canceled = runtime.getLyrics(track, controller.signal)
  const first = (post.mock.calls.at(-1)![0] as any).message
  expect(first.data.info.musicInfo).toEqual(track.sourceData)
  const rejection = expect(canceled).rejects.toThrow('取消')
  controller.abort()
  await rejection
  receive({ kind: 'response', id: first.id, value: { lyric: 'late' } })
  expect(runtime.manifest).not.toBeNull()
  const invalid = runtime.getLyrics(track)
  const second = (post.mock.calls.at(-1)![0] as any).message
  receive({ kind: 'response', id: second.id, value: { lyric: 'x'.repeat(51201) } })
  await expect(invalid).rejects.toThrow('长度')
  expect(runtime.manifest).not.toBeNull()
})
it('metadata timeout rejects only that request', async () => {
  const runtime = new SourceRuntime()
  runtimes.push(runtime)
  const { init, frame, start } = await boot(runtime)
  window.dispatchEvent(
    new MessageEvent('message', {
      source: frame.contentWindow,
      data: {
        token: start.token,
        message: {
          kind: 'inited',
          data: {
            sources: { kw: { type: 'music', actions: ['musicUrl', 'lyric'], qualitys: ['128k'] } },
          },
        },
      },
    }),
  )
  await init
  vi.useFakeTimers()
  const result = runtime.getLyrics({
    id: '1',
    source: 'kw',
    sourceId: '1',
    name: '',
    singer: '',
    album: '',
    duration: 0,
  })
  const rejected = expect(result).rejects.toThrow('超时')
  await vi.advanceTimersByTimeAsync(20001)
  await rejected
  expect(runtime.manifest).not.toBeNull()
  expect(frame.isConnected).toBe(true)
})
it('canceled metadata keeps bounded worker occupancy until real responses, leaving audio usable', async () => {
  const runtime = new SourceRuntime()
  runtimes.push(runtime)
  const { init, frame, start, post } = await boot(runtime)
  const receive = (message: unknown) =>
    window.dispatchEvent(
      new MessageEvent('message', {
        source: frame.contentWindow,
        data: { token: start.token, message },
      }),
    )
  receive({
    kind: 'inited',
    data: {
      sources: { kw: { type: 'music', actions: ['musicUrl', 'lyric', 'pic'], qualitys: ['128k'] } },
    },
  })
  await init
  const track = {
    id: '1',
    source: 'kw' as const,
    sourceId: '1',
    name: '',
    singer: '',
    album: '',
    duration: 0,
  }
  const controller = new AbortController()
  const lyric = runtime.getLyrics(track, controller.signal)
  const lyricId = (post.mock.calls.at(-1)![0] as any).message.id
  const picture = runtime.getPicture(track, controller.signal)
  const pictureId = (post.mock.calls.at(-1)![0] as any).message.id
  const canceledLyrics = expect(lyric).rejects.toThrow('取消')
  const canceledPicture = expect(picture).rejects.toThrow('取消')
  controller.abort()
  await Promise.all([canceledLyrics, canceledPicture])
  const count = post.mock.calls.length
  for (let i = 0; i < 5; i++) await expect(runtime.getLyrics(track)).rejects.toThrow('繁忙')
  expect(post.mock.calls).toHaveLength(count)
  const audio = runtime.resolve(track, '128k')
  const audioId = (post.mock.calls.at(-1)![0] as any).message.id
  receive({ kind: 'response', id: audioId, value: 'https://music.example/audio' })
  await expect(audio).resolves.toBe('https://music.example/audio')
  receive({ kind: 'response', id: lyricId, value: { lyric: 'late' } })
  const fresh = runtime.getLyrics(track)
  const freshId = (post.mock.calls.at(-1)![0] as any).message.id
  receive({ kind: 'response', id: freshId, value: { lyric: 'fresh' } })
  await expect(fresh).resolves.toMatchObject({ lyric: 'fresh' })
  receive({ kind: 'response', id: pictureId, value: 'https://image.example/pic' })
})
