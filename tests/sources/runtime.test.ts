import { afterEach, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { invoke } from '@tauri-apps/api/core'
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

it('normalizes binary request bodies for the host transport', async () => {
  const runtime = new SourceRuntime()
  runtimes.push(runtime)
  const { frame, start, init } = await boot(runtime)
  init.catch(() => {})
  const before = vi.mocked(invoke).mock.calls.length
  window.dispatchEvent(
    new MessageEvent('message', {
      source: frame.contentWindow,
      data: {
        token: start.token,
        message: {
          kind: 'http',
          id: 'binary-body',
          url: 'https://example.com/sign',
          options: { method: 'POST', timeout: 1500, body: new Uint8Array([0, 255, 128]) },
        },
      },
    }),
  )
  await vi.waitFor(() => expect(vi.mocked(invoke).mock.calls.length).toBeGreaterThan(before))
  const call = vi.mocked(invoke).mock.calls.at(-1)!
  expect(call[0]).toBe('http_request')
  expect(call[1]).toMatchObject({
    request: { method: 'POST', bodyBase64: 'AP+A', timeoutMs: 1500 },
  })
})

it('rejects request timeout outside the host bounds before invocation', async () => {
  const runtime = new SourceRuntime()
  runtimes.push(runtime)
  const { frame, start, init, post } = await boot(runtime)
  init.catch(() => {})
  const before = vi.mocked(invoke).mock.calls.length
  window.dispatchEvent(
    new MessageEvent('message', {
      source: frame.contentWindow,
      data: {
        token: start.token,
        message: {
          kind: 'http',
          id: 'bad-timeout',
          url: 'https://example.com/sign',
          options: { timeout: 999 },
        },
      },
    }),
  )
  await vi.waitFor(() =>
    expect(post.mock.calls.at(-1)![0] as any).toMatchObject({
      message: { kind: 'http-response', id: 'bad-timeout' },
    }),
  )
  expect(vi.mocked(invoke).mock.calls.length).toBe(before)
})

it('encodes multipart fields and files without accepting conflicting bodies', async () => {
  const runtime = new SourceRuntime()
  runtimes.push(runtime)
  const { frame, start, init } = await boot(runtime)
  init.catch(() => {})
  const before = vi.mocked(invoke).mock.calls.length
  window.dispatchEvent(
    new MessageEvent('message', {
      source: frame.contentWindow,
      data: {
        token: start.token,
        message: {
          kind: 'http',
          id: 'multipart-body',
          url: 'https://example.com/upload',
          options: {
            method: 'POST',
            formData: [
              { name: 'title', value: 'hello' },
              {
                name: 'payload',
                filename: 'data.bin',
                contentType: 'application/octet-stream',
                value: new Uint8Array([1, 2, 3]),
              },
            ],
          },
        },
      },
    }),
  )
  await vi.waitFor(() => expect(vi.mocked(invoke).mock.calls.length).toBeGreaterThan(before))
  const request = vi.mocked(invoke).mock.calls.at(-1)![1] as any
  expect(request.request.bodyBase64).toEqual(expect.any(String))
  expect(request.request.timeoutMs).toBe(20_000)
  expect(request.request.headers['Content-Type']).toMatch(/^multipart\/form-data; boundary=/)
  const decodedBytes = Uint8Array.from(atob(request.request.bodyBase64), (char) =>
    char.charCodeAt(0),
  )
  const decoded = new TextDecoder().decode(decodedBytes)
  expect(decoded).toContain('name="title"')
  expect(decoded).toContain('hello')
  expect(decoded).toContain('filename="data.bin"')
  expect(
    decodedBytes.some(
      (_, index) =>
        decodedBytes[index] === 1 && decodedBytes[index + 1] === 2 && decodedBytes[index + 2] === 3,
    ),
  ).toBe(true)

  window.dispatchEvent(
    new MessageEvent('message', {
      source: frame.contentWindow,
      data: {
        token: start.token,
        message: {
          kind: 'http',
          id: 'conflict',
          url: 'https://example.com/upload',
          options: { body: 'text', bodyBase64: 'AP+A' },
        },
      },
    }),
  )
  await vi.waitFor(() => expect(frame.contentWindow).toBeTruthy())
  expect(vi.mocked(invoke).mock.calls.at(-1)![1]).toEqual(request)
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

async function cloningRuntime() {
  const runtime = new SourceRuntime()
  runtimes.push(runtime)
  const { init, frame, start, post } = await boot(runtime)
  const delivered: any[] = []
  // jsdom's postMessage does not enforce the browser's structured-clone boundary.
  post.mockImplementation((value: unknown) => {
    delivered.push(structuredClone(value))
  })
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
      sources: {
        kw: {
          type: 'music',
          actions: ['musicUrl', 'lyric', 'pic'],
          qualitys: ['128k'],
        },
      },
    },
  })
  await init
  return { runtime, frame, delivered, receive }
}
const transportTrack = {
  id: 'kw:1',
  source: 'kw' as const,
  sourceId: '1',
  name: 'Track',
  singer: 'Artist',
  album: 'Album',
  duration: 20,
  sourceData: { songmid: '1', raw: { id: '1', flags: [1, 2] }, types: [{ type: '128k' }] },
}
it.each(['musicUrl', 'lyric', 'pic'] as const)(
  'sends deeply reactive musicInfo through real structured clone: %s',
  async (action) => {
    const { runtime, delivered, receive } = await cloningRuntime()
    const queue = reactive([transportTrack])
    const track = { ...queue[0] }
    const pending =
      action === 'musicUrl'
        ? runtime.resolve(track, '128k')
        : action === 'lyric'
          ? runtime.getLyrics(track)
          : runtime.getPicture(track)
    const outcome = pending.then(
      (value) => ({ value }),
      (error) => ({ error }),
    )
    const request = delivered.at(-1)?.message
    if (request)
      receive({
        kind: 'response',
        id: request.id,
        value: action === 'lyric' ? { lyric: '[00:01]Line' } : 'https://example.com/resource',
      })
    const result = await outcome
    expect(result).not.toHaveProperty('error')
    expect(request.data.action).toBe(action)
    expect(request.data.info.musicInfo).toEqual(transportTrack.sourceData)
    // The transport owns its snapshot; a later reactive edit cannot change it.
    queue[0].sourceData.raw.flags.push(3)
    expect(request.data.info.musicInfo.raw.flags).toEqual([1, 2])
    queue[0].sourceData.raw.flags.pop()
  },
)
it('a failed audio send leaves no delayed timeout that stops the source', async () => {
  const { runtime, frame } = await cloningRuntime()
  vi.useFakeTimers()
  await expect(
    runtime.resolve({ ...transportTrack, sourceData: { unsupported: () => {} } }, '128k'),
  ).rejects.toMatchObject({ name: 'DataCloneError' })
  await vi.advanceTimersByTimeAsync(20001)
  expect(runtime.manifest).not.toBeNull()
  expect(frame.isConnected).toBe(true)
})
it('failed metadata sends release slots immediately for a later valid request', async () => {
  const { runtime, delivered, receive } = await cloningRuntime()
  const bad = { ...transportTrack, sourceData: { unsupported: () => {} } }
  for (let i = 0; i < 2; i++)
    await expect(runtime.getLyrics(bad)).rejects.toMatchObject({ name: 'DataCloneError' })
  const outcome = runtime.getLyrics(transportTrack).then(
    (value) => ({ value }),
    (error) => ({ error }),
  )
  const request = delivered.at(-1)?.message
  if (request) receive({ kind: 'response', id: request.id, value: { lyric: '[00:01]Recovered' } })
  const result = await outcome
  expect(result).not.toHaveProperty('error')
  expect(result).toHaveProperty('value.lyric', '[00:01]Recovered')
})

it.each(
  (['musicUrl', 'lyric', 'pic'] as const).flatMap((action) =>
    [
      {
        label: 'legacy',
        songmid: '6005667KN03',
        copyrightId: undefined,
        expectedSongmid: '1145167522',
      },
      {
        label: 'legacy-search',
        songmid: '6005667KN03',
        copyrightId: undefined,
        expectedSongmid: '1145167522',
      },
      {
        label: 'modern',
        songmid: '1145167522',
        copyrightId: '6005667KN03',
        expectedSongmid: '1145167522',
      },
      {
        label: 'custom',
        songmid: 'custom-song',
        copyrightId: 'custom-copy',
        expectedSongmid: 'custom-song',
      },
    ].map((record) => ({ action, ...record })),
  ),
)(
  'preserves correct Migu source metadata for $action / $label without rewriting the saved track',
  async ({ action, label, songmid, copyrightId, expectedSongmid }) => {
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
            data: {
              sources: {
                mg: { type: 'music', actions: ['musicUrl', 'lyric', 'pic'], qualitys: ['128k'] },
              },
            },
          },
        },
      }),
    )
    await init
    const sourceData = Object.freeze({
      songmid,
      ...(copyrightId ? { copyrightId } : {}),
      types: Object.freeze(
        label === 'legacy-search'
          ? []
          : [{ type: '128k', size: label.startsWith('legacy') ? '' : 'custom size' }],
      ),
      _types: Object.freeze({
        '128k': Object.freeze({ size: label.startsWith('legacy') ? '' : 'custom size' }),
      }),
      raw: {
        songId: '1145167522',
        copyrightId: '6005667KN03',
        audioFormats: [{ formatType: 'PQ', asize: '3473033' }],
      },
    })
    const track = {
      id: 'mg:6005667KN03',
      source: 'mg' as const,
      sourceId: '6005667KN03',
      name: 'Song',
      singer: 'Singer',
      album: '',
      duration: 123,
      sourceData,
    }
    const pending =
      action === 'musicUrl'
        ? runtime.resolve(track, '128k')
        : action === 'lyric'
          ? runtime.getLyrics(track)
          : runtime.getPicture(track)
    const request = (post.mock.calls.at(-1)![0] as any).message
    const value = action === 'lyric' ? { lyric: '[00:01]hello' } : 'https://example.com/media'
    window.dispatchEvent(
      new MessageEvent('message', {
        source: frame.contentWindow,
        data: { token: start.token, message: { kind: 'response', id: request.id, value } },
      }),
    )
    await pending
    expect(request.data.info.musicInfo).toMatchObject({
      songmid: expectedSongmid,
      copyrightId: copyrightId ?? '6005667KN03',
    })
    expect(request.data.info.musicInfo.types).toEqual([
      { type: '128k', size: label.startsWith('legacy') ? '3473033' : 'custom size' },
    ])
    expect(request.data.info.musicInfo._types).toEqual({
      '128k': { size: label.startsWith('legacy') ? '3473033' : 'custom size' },
    })
    if (label === 'legacy-search') expect(sourceData.types).toHaveLength(0)
    else expect(sourceData.types[0].size).toBe(label.startsWith('legacy') ? '' : 'custom size')
    expect(sourceData._types['128k'].size).toBe(label.startsWith('legacy') ? '' : 'custom size')
    expect(sourceData.songmid).toBe(songmid)
    if (copyrightId) expect(sourceData.copyrightId).toBe(copyrightId)
    else expect(sourceData).not.toHaveProperty('copyrightId')
  },
)
