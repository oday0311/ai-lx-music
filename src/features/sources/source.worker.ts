import CryptoJS from 'crypto-js'
import { Buffer } from 'buffer'
import { inflate, deflate } from 'pako'
const scope = self as unknown as {
  postMessage: (data: unknown) => void
  onmessage: ((event: MessageEvent) => void) | null
}
const events: Record<string, ((data: any) => any) | undefined> = {}
const requests = new Map<string, (error: Error | null, response?: any, body?: any) => void>()
let ready = false
const fail = (error: unknown) =>
  scope.postMessage({
    kind: 'error',
    message: error instanceof Error ? error.message : String(error),
  })
const toWords = (value: any) =>
  CryptoJS.lib.WordArray.create(Buffer.from(value) as unknown as number[])
const fromWords = (words: CryptoJS.lib.WordArray) =>
  Buffer.from(words.toString(CryptoJS.enc.Hex), 'hex')
const lx = {
  EVENT_NAMES: { request: 'request', inited: 'inited', updateAlert: 'updateAlert' },
  env: 'desktop',
  version: '2.0.0',
  currentScriptInfo: {} as Record<string, string>,
  on(event: string, callback: (data: any) => any) {
    if (event !== 'request') return Promise.reject(new Error('不支持事件 ' + event))
    events.request = callback
    return Promise.resolve()
  },
  send(event: string, data: unknown) {
    if (event === 'inited') {
      if (ready) return Promise.reject(new Error('脚本重复初始化'))
      ready = true
      scope.postMessage({ kind: 'inited', data })
      return Promise.resolve()
    }
    return Promise.reject(new Error('暂不支持事件 ' + event))
  },
  request(
    url: string,
    options: any,
    callback: (error: Error | null, response?: any, body?: any) => void,
  ) {
    const id = crypto.randomUUID()
    requests.set(id, callback)
    scope.postMessage({ kind: 'http', id, url, options })
    return () => {
      requests.delete(id)
      scope.postMessage({ kind: 'cancel-http', id })
    }
  },
  utils: {
    buffer: {
      from: Buffer.from.bind(Buffer),
      bufToString: (data: any, format: BufferEncoding) => Buffer.from(data).toString(format),
    },
    crypto: {
      md5: (input: string) => CryptoJS.MD5(input).toString(),
      randomBytes: (size: number) => {
        if (!Number.isInteger(size) || size < 0 || size > 65536)
          throw new Error('randomBytes 长度无效')
        return Buffer.from(crypto.getRandomValues(new Uint8Array(size)))
      },
      aesEncrypt: (input: any, mode: string, key: any, iv: any) => {
        const match = mode.toLowerCase().match(/^aes-(128|192|256)-(cbc|ecb)$/)
        if (!match) throw new Error('暂不支持 AES 模式 ' + mode)
        const buffer = Buffer.from(key)
        if (buffer.length !== Number(match[1]) / 8) throw new Error('AES key 长度无效')
        const result = CryptoJS.AES.encrypt(toWords(input), toWords(buffer), {
          iv: iv ? toWords(iv) : undefined,
          mode: match[2] === 'ecb' ? CryptoJS.mode.ECB : CryptoJS.mode.CBC,
          padding: CryptoJS.pad.Pkcs7,
        })
        return fromWords(result.ciphertext)
      },
      rsaEncrypt: () => {
        throw new Error('此版本尚不支持 RSA_NO_PADDING，请使用不依赖此 API 的音源')
      },
    },
    zlib: {
      inflate: async (data: any) => Buffer.from(inflate(Buffer.from(data))),
      deflate: async (data: any) => Buffer.from(deflate(Buffer.from(data))),
    },
  },
}
scope.onmessage = async (event) => {
  const message = event.data
  try {
    if (message.kind === 'load') {
      lx.currentScriptInfo = { ...message.info, rawScript: message.script }
      if (!Object.hasOwn(globalThis, 'lx')) Object.defineProperty(globalThis, 'lx', { value: lx })
      new Function('lx', message.script)(lx)
    } else if (message.kind === 'request') {
      if (!events.request) throw new Error('音源未注册 request 处理器')
      try {
        const value = await events.request.call(lx, message.data)
        scope.postMessage({ kind: 'response', id: message.id, value })
      } catch (e) {
        scope.postMessage({
          kind: 'response',
          id: message.id,
          error: e instanceof Error ? e.message : String(e),
        })
      }
    } else if (message.kind === 'http-response') {
      const callback = requests.get(message.id)
      requests.delete(message.id)
      if (callback) {
        if (message.error) callback(new Error(message.error), null, null)
        else {
          const resp = message.response
          let body: unknown = resp.body
          try {
            body = JSON.parse(resp.body)
          } catch {}
          const { rawBase64, ...metadata } = resp
          const raw = Buffer.from(rawBase64, 'base64')
          const response = {
            ...metadata,
            statusMessage: '',
            bytes: raw.length,
            raw,
            body,
          }
          callback(null, response, body)
        }
      }
    }
  } catch (e) {
    fail(e)
  }
}
