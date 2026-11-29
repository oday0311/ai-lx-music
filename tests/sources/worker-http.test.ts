import { afterEach, beforeEach, expect, it, vi } from 'vitest'
let worker: { postMessage: ReturnType<typeof vi.fn>; onmessage: any }
let capture: ReturnType<typeof vi.fn>
beforeEach(async () => {
  vi.resetModules()
  worker = { postMessage: vi.fn(), onmessage: null }
  capture = vi.fn()
  vi.stubGlobal('self', worker)
  vi.stubGlobal('captureHttp', capture)
  await import('../../src/features/sources/source.worker')
})
afterEach(() => vi.unstubAllGlobals())
async function request() {
  await worker.onmessage({
    data: {
      kind: 'load',
      info: {},
      script: "lx.request('https://example.com/data', {}, (...args) => captureHttp(...args))",
    },
  })
  return worker.postMessage.mock.calls.at(-1)![0].id
}
it.each([
  { body: '�\u0000�', rawBase64: '/wCA', raw: [255, 0, 128], parsed: '�\u0000�' },
  {
    body: '{"ok":true}',
    rawBase64: 'eyJvayI6dHJ1ZX0=',
    raw: [123, 34, 111, 107, 34, 58, 116, 114, 117, 101, 125],
    parsed: { ok: true },
  },
  { body: '中', rawBase64: '5Lit', raw: [228, 184, 173], parsed: '中' },
  { body: '', rawBase64: '', raw: [], parsed: '' },
])('preserves response bytes and body: $rawBase64', async ({ body, rawBase64, raw, parsed }) => {
  const id = await request()
  await worker.onmessage({
    data: {
      kind: 'http-response',
      id,
      response: { statusCode: 200, headers: {}, body, rawBase64 },
    },
  })
  const [error, response, result] = capture.mock.calls[0]
  expect(error).toBeNull()
  expect(Array.from(response.raw)).toEqual(raw)
  expect(response.bytes).toBe(raw.length)
  expect(result).toEqual(parsed)
  expect(response.body).toEqual(parsed)
})
it('delivers an HTTP failure once without a response', async () => {
  const id = await request()
  const data = { kind: 'http-response', id, error: 'request failed' }
  await worker.onmessage({ data })
  await worker.onmessage({ data })
  expect(capture.mock.calls).toHaveLength(1)
  expect(capture.mock.calls[0][0].message).toBe('request failed')
  expect(capture.mock.calls[0].slice(1)).toEqual([null, null])
})

it('ignores a late response after script cancellation', async () => {
  await worker.onmessage({
    data: {
      kind: 'load',
      info: {},
      script:
        "const cancel = lx.request('https://example.com/data', {}, (...args) => captureHttp(...args)); cancel()",
    },
  })
  const id = worker.postMessage.mock.calls.find(([m]) => m.kind === 'http')![0].id
  await worker.onmessage({
    data: {
      kind: 'http-response',
      id,
      response: { statusCode: 200, headers: {}, body: '', rawBase64: '' },
    },
  })
  expect(capture.mock.calls).toHaveLength(0)
  expect(worker.postMessage.mock.calls.at(-1)![0]).toEqual({ kind: 'cancel-http', id })
})
