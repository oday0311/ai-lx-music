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
