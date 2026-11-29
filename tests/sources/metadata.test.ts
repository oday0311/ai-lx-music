import { beforeEach, expect, it, vi } from 'vitest'
const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke }))
import { metadataResolvers } from '../../src/features/metadata/resolvers'
import type { SourceRuntime } from '../../src/features/sources/runtime'
const track = {
  id: 'kw:1',
  source: 'kw' as const,
  sourceId: '1',
  name: 'A',
  singer: '',
  album: '',
  duration: 0,
}
beforeEach(() => {
  invoke.mockReset()
})
function setup(actions: string[] = [], active = false) {
  const runtime = {
    manifest: { sources: { kw: { actions } } },
    getLyrics: vi.fn(),
    getPicture: vi.fn(),
  }
  const onHostApproval = vi.fn()
  return {
    runtime,
    onHostApproval,
    resolvers: metadataResolvers({
      runtime: runtime as unknown as SourceRuntime,
      active: () => active,
      onHostApproval,
    }),
  }
}
it('native platform fallback works without an active source and cancels by request id', async () => {
  const { runtime, resolvers } = setup()
  let finish!: (value: unknown) => void
  invoke.mockImplementation((command) =>
    command === 'cancel_request'
      ? Promise.resolve()
      : new Promise((r) => {
          finish = r
        }),
  )
  const controller = new AbortController()
  const result = resolvers.lyrics(track, controller.signal)
  const args = invoke.mock.calls[0][1]
  expect(invoke.mock.calls[0][0]).toBe('fetch_track_lyrics')
  controller.abort()
  expect(invoke).toHaveBeenCalledWith('cancel_request', { requestId: args.requestId })
  finish({ lyric: 'late' })
  await expect(result).rejects.toThrow('取消')
  expect(runtime.getLyrics).not.toHaveBeenCalled()
})
it('existing lyrics avoid network, declared source failures fallback, and pictures are verified natively', async () => {
  const { runtime, resolvers } = setup(['lyric', 'pic'], true)
  const signal = new AbortController().signal
  expect(await resolvers.lyrics({ ...track, lyric: 'existing' }, signal)).toEqual({
    lyric: 'existing',
    tlyric: '',
    rlyric: '',
  })
  expect(invoke).not.toHaveBeenCalled()
  runtime.getLyrics.mockRejectedValue(new Error('source failed'))
  invoke.mockResolvedValueOnce({ lyric: 'fallback' })
  expect((await resolvers.lyrics(track, signal))?.lyric).toBe('fallback')
  runtime.getPicture.mockResolvedValue('https://image.example/cover.png')
  invoke.mockResolvedValueOnce('data:image/png;base64,AA==')
  expect(await resolvers.artwork(track, signal)).toBe('data:image/png;base64,AA==')
  expect(invoke.mock.calls.at(-1)?.[1]).toMatchObject({ url: 'https://image.example/cover.png' })
})
it('unknown platforms do not hit native platform endpoints and Fake IP errors expose approval', async () => {
  const { resolvers, onHostApproval } = setup()
  const signal = new AbortController().signal
  expect(await resolvers.lyrics({ ...track, source: 'tx' }, signal)).toBeNull()
  expect(invoke).not.toHaveBeenCalled()
  invoke.mockRejectedValue({ code: 'FAKE_IP_HOST', message: 'image.example' })
  await expect(resolvers.artwork(track, signal)).rejects.toMatchObject({ code: 'FAKE_IP_HOST' })
  expect(onHostApproval).toHaveBeenCalledWith('image.example')
})
