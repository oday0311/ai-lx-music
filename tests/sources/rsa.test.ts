import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const publicKey = `-----BEGIN PUBLIC KEY-----
MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDgtQn2JZ34ZC28NWYpAUd98iZ37BUrX/aKzmFbt7clFSs6sXqHauqKWqdtLkF2KexO40H1YTX8z2lSgBBOAxLsvaklV8k4cBFK9snQXE9/DDaFt6Rr7iVZMldczhC0JNgTz+SHXT6CBHuX3e9SdB1Ua44oncaTWz7OBGLbCiK45wIDAQAB
-----END PUBLIC KEY-----`

let worker: { postMessage: ReturnType<typeof vi.fn>; onmessage: any }

beforeEach(async () => {
  vi.resetModules()
  worker = { postMessage: vi.fn(), onmessage: null }
  vi.stubGlobal('self', worker)
  await import('../../src/features/sources/source.worker')
})

afterEach(() => vi.unstubAllGlobals())

it('performs RSA_NO_PADDING with the LX-compatible 1024-bit public key', async () => {
  await worker.onmessage({
    data: {
      kind: 'load',
      info: {},
      script: `self.postMessage({ kind: 'rsa-result', value: Array.from(lx.utils.crypto.rsaEncrypt(lx.utils.buffer.from('0123456789abcdef'), ${JSON.stringify(publicKey)})) })`,
    },
  })
  expect(worker.postMessage).toHaveBeenCalledWith({
    kind: 'rsa-result',
    value: Array.from(
      Buffer.from(
        'ac744caab466f1fd5a75228365d15df7add288e8982a2c8f80da5f8f22d54834b5e1eab04dde9dac7341851a98de37463d8ba01d9e9c4d2c546c0f948e3163c667785a1b9c4f160305b0fb1ec3b698de0c704719b2fbc469582654b9c2595317dc40c3ecee32baa6d9753970b66667c01bde9ad34048fa8b2b0f628e56a5bf49',
        'hex',
      ),
    ),
  })
})

it('rejects unsupported RSA inputs', async () => {
  await worker.onmessage({
    data: {
      kind: 'load',
      info: {},
      script: `lx.utils.crypto.rsaEncrypt(lx.utils.buffer.from('${'x'.repeat(129)}'), ${JSON.stringify(publicKey)})`,
    },
  })
  expect(worker.postMessage).toHaveBeenCalledWith(
    expect.objectContaining({ kind: 'error', message: expect.stringContaining('RSA') }),
  )
})
