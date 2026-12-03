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
type RsaPublicKey = { modulus: bigint; exponent: bigint; size: number }
const derLength = (bytes: Uint8Array, offset: number) => {
  const first = bytes[offset++]
  if (first < 0x80) return { length: first, offset }
  const count = first & 0x7f
  if (!count || count > 4 || offset + count > bytes.length) throw new Error('RSA 公钥 DER 长度无效')
  let length = 0
  for (let i = 0; i < count; i++) length = length * 256 + bytes[offset++]
  return { length, offset }
}
const derPart = (bytes: Uint8Array, offset: number) => {
  if (offset >= bytes.length) throw new Error('RSA 公钥 DER 数据不完整')
  const tag = bytes[offset++]
  const parsed = derLength(bytes, offset)
  const start = parsed.offset
  const end = start + parsed.length
  if (end > bytes.length) throw new Error('RSA 公钥 DER 数据不完整')
  return { tag, start, end, next: end }
}
const derInteger = (bytes: Uint8Array, part: ReturnType<typeof derPart>) => {
  if (part.tag !== 0x02 || part.start === part.end) throw new Error('RSA 公钥整数无效')
  let value = BigInt(0)
  for (let i = part.start; i < part.end; i++) value = (value << BigInt(8)) | BigInt(bytes[i])
  return value
}
const bytesToBigInt = (bytes: Uint8Array) => {
  let value = BigInt(0)
  for (const byte of bytes) value = (value << BigInt(8)) | BigInt(byte)
  return value
}
const decodeBase64 = (value: string) => {
  const binary = atob(value)
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}
function parseRsaPublicKey(pem: string): RsaPublicKey {
  if (typeof pem !== 'string' || pem.length > 16 * 1024) throw new Error('RSA 公钥无效')
  const match = pem.match(
    /-----BEGIN (?:RSA )?PUBLIC KEY-----([\s\S]+?)-----END (?:RSA )?PUBLIC KEY-----/,
  )
  if (!match) throw new Error('RSA 公钥格式无效')
  const der = decodeBase64(match[1].replace(/\s/g, ''))
  const outer = derPart(der, 0)
  if (outer.tag !== 0x30 || outer.end !== der.length) throw new Error('RSA 公钥 DER 格式无效')
  let cursor = outer.start
  let modulusPart: ReturnType<typeof derPart>
  let exponentPart: ReturnType<typeof derPart>
  let integerBytes = der
  const first = derPart(der, cursor)
  if (first.tag === 0x30) {
    const bitString = derPart(der, first.next)
    if (bitString.tag !== 0x03 || bitString.start >= bitString.end || der[bitString.start] !== 0)
      throw new Error('RSA 公钥 BIT STRING 无效')
    const nested = der.subarray(bitString.start + 1, bitString.end)
    const sequence = derPart(nested, 0)
    if (sequence.tag !== 0x30 || sequence.end !== nested.length) throw new Error('RSA 公钥主体无效')
    modulusPart = derPart(nested, sequence.start)
    exponentPart = derPart(nested, modulusPart.next)
    integerBytes = nested
  } else {
    modulusPart = first
    exponentPart = derPart(der, modulusPart.next)
  }
  const modulus = derInteger(integerBytes, modulusPart)
  const exponent = derInteger(integerBytes, exponentPart)
  const size = Math.ceil(modulus.toString(2).length / 8)
  if (
    size !== 128 ||
    exponent < BigInt(3) ||
    exponent >= modulus ||
    exponent % BigInt(2) === BigInt(0)
  )
    throw new Error('仅支持有效的 1024 位 RSA 公钥')
  return { modulus, exponent, size }
}
function modPow(base: bigint, exponent: bigint, modulus: bigint): bigint {
  let result = BigInt(1)
  let current = base % modulus
  let remaining = exponent
  while (remaining > BigInt(0)) {
    if (remaining & BigInt(1)) result = (result * current) % modulus
    current = (current * current) % modulus
    remaining >>= BigInt(1)
  }
  return result
}
function rsaNoPadding(input: any, pem: string): Buffer {
  const key = parseRsaPublicKey(pem)
  const data = Buffer.from(input)
  if (data.length > key.size) throw new Error('RSA 输入超过 128 字节')
  const padded = Buffer.concat([Buffer.alloc(key.size - data.length), data])
  const encrypted = modPow(bytesToBigInt(padded), key.exponent, key.modulus)
  const output = Buffer.alloc(key.size)
  let value = encrypted
  for (let index = key.size - 1; index >= 0; index--) {
    output[index] = Number(value & BigInt(0xff))
    value >>= BigInt(8)
  }
  return output
}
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
      rsaEncrypt: rsaNoPadding,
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
