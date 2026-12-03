import { invoke, convertFileSrc } from '@tauri-apps/api/core'
import { miguAudioTypes } from './music-info'
import { toRaw } from 'vue'
import workerUrl from './source.worker?worker&url'
import {
  validateManifest,
  validateLyrics,
  validateAudioUrl,
  scriptInfo,
  assertSourceMessage,
  type SourceManifest,
} from './protocol'
import { type Track, type Quality, errorMessage } from '../../domain/music'
// Repair old saved Migu metadata at the source boundary without changing the track.
function sourceMusicInfo(track: Track): Record<string, unknown> {
  const info = track.sourceData ?? {
    name: track.name,
    singer: track.singer,
    songmid: track.sourceId,
    source: track.source,
  }
  if (track.source !== 'mg') return info
  const raw = info.raw
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return info
  const record = raw as Record<string, unknown>
  const validId = (value: unknown) =>
    (typeof value === 'string' && value.trim() !== '') ||
    (typeof value === 'number' && Number.isFinite(value))
  const repaired = { ...info }
  if (!validId(repaired.copyrightId) && validId(record.copyrightId))
    repaired.copyrightId = record.copyrightId
  if (
    validId(record.songId) &&
    (!validId(repaired.songmid) || String(repaired.songmid) === String(repaired.copyrightId))
  )
    repaired.songmid = record.songId
  const qualities = miguAudioTypes(record.audioFormats)
  if (qualities.length) {
    const sizes = new Map(qualities.map(({ type, size }) => [String(type), size]))
    const fillSize = (value: unknown, type: unknown): unknown => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value
      const size = (value as Record<string, unknown>).size
      const fallback = sizes.get(String(type))
      return fallback && (size === undefined || size === null || size === '')
        ? { ...value, size: fallback }
        : value
    }
    repaired.types =
      Array.isArray(info.types) && info.types.length
        ? info.types.map((value) => fillSize(value, value?.type))
        : qualities
    const previous =
      info._types && typeof info._types === 'object' && !Array.isArray(info._types)
        ? (info._types as Record<string, unknown>)
        : {}
    const qualityMap = { ...previous }
    for (const { type } of qualities) qualityMap[type] = fillSize(previous[type] ?? {}, type)
    repaired._types = qualityMap
  }
  return repaired
}
// Source DTOs may come from reactive queues, including proxies nested below a shallow copy.
// Preserve the DTO shape and let postMessage reject unsupported values instead of silently
// dropping them (as JSON serialization would). Shared references and cycles remain intact.
function messageSnapshot(value: unknown, copies = new WeakMap<object, unknown>()): unknown {
  if (value === null || typeof value !== 'object') return value
  const raw = toRaw(value)
  const array = Array.isArray(raw)
  const prototype = Object.getPrototypeOf(raw)
  if (!array && prototype !== Object.prototype && prototype !== null) return raw
  if (copies.has(raw)) return copies.get(raw)
  const result = array ? new Array(raw.length) : Object.create(null)
  copies.set(raw, result)
  for (const key of Object.keys(raw)) {
    Object.defineProperty(result, key, {
      value: messageSnapshot((raw as Record<string, unknown>)[key], copies),
      enumerable: true,
      writable: true,
      configurable: true,
    })
  }
  return result
}
interface Pending {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}
const MAX_REQUEST_BODY = 2 * 1024 * 1024
const DEFAULT_REQUEST_TIMEOUT = 20_000
const MIN_REQUEST_TIMEOUT = 1_000

function asBytes(value: unknown): Uint8Array | null {
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value))
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  return null
}

function toBase64(bytes: Uint8Array): string {
  if (bytes.byteLength > MAX_REQUEST_BODY) throw new Error('请求体超过 2 MB')
  let binary = ''
  const chunk = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunk)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk))
  return btoa(binary)
}

function encodeMultipart(formData: unknown): { bodyBase64: string; contentType: string } {
  if (!Array.isArray(formData) || formData.length > 64)
    throw new Error('multipart formData 格式无效')
  const boundaryBytes = new Uint8Array(18)
  crypto.getRandomValues(boundaryBytes)
  const boundary = `----AILX${Array.from(boundaryBytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
  const chunks: Uint8Array[] = []
  const encoder = new TextEncoder()
  let total = 0
  const append = (value: Uint8Array) => {
    total += value.byteLength
    if (total > MAX_REQUEST_BODY) throw new Error('请求体超过 2 MB')
    chunks.push(value)
  }
  for (const entry of formData) {
    if (!entry || typeof entry !== 'object') throw new Error('multipart 字段格式无效')
    const item = entry as Record<string, unknown>
    if (typeof item.name !== 'string' || !item.name || item.name.length > 256)
      throw new Error('multipart 字段名无效')
    const bytes = asBytes(item.value)
    const isFile = bytes !== null
    if (
      isFile &&
      (typeof item.filename !== 'string' || !item.filename || item.filename.length > 256)
    )
      throw new Error('multipart 文件名无效')
    if (isFile && (typeof item.contentType !== 'string' || item.contentType.length > 256))
      throw new Error('multipart Content-Type 无效')
    const disposition = `Content-Disposition: form-data; name="${item.name.replace(/[\r\n"]/g, '_')}"${isFile ? `; filename="${String(item.filename).replace(/[\r\n"]/g, '_')}"` : ''}`
    append(encoder.encode(`--${boundary}\r\n${disposition}\r\n`))
    if (isFile) append(encoder.encode(`Content-Type: ${item.contentType}\r\n`))
    append(encoder.encode('\r\n'))
    append(bytes ?? encoder.encode(String(item.value ?? '')))
    append(encoder.encode('\r\n'))
  }
  append(encoder.encode(`--${boundary}--\r\n`))
  const result = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.byteLength
  }
  return {
    bodyBase64: toBase64(result),
    contentType: `multipart/form-data; boundary=${boundary}`,
  }
}

function normalizeTimeout(value: unknown): number {
  if (value == null) return DEFAULT_REQUEST_TIMEOUT
  if (
    !Number.isInteger(value) ||
    Number(value) < MIN_REQUEST_TIMEOUT ||
    Number(value) > DEFAULT_REQUEST_TIMEOUT
  )
    throw new Error('请求 timeout 必须在 1000–20000 毫秒之间')
  return Number(value)
}
export class SourceRuntime {
  private frame: HTMLIFrameElement | null = null
  private token = ''
  private pending = new Map<string, Pending>()
  private requests = new Set<string>()
  private metadataInFlight = new Set<string>()
  private init: Pending | null = null
  private listener: ((event: MessageEvent) => void) | null = null
  onHostApproval: (host: string) => void = () => {}
  onStopped: () => void = () => {}
  manifest: SourceManifest | null = null
  async load(script: string): Promise<SourceManifest> {
    this.dispose()
    const token = crypto.randomUUID()
    this.token = token
    const harness = await fetch(workerUrl).then((r) => {
      if (!r.ok) throw new Error('无法载入音源沙箱')
      return r.text()
    })
    if (this.token !== token) throw new Error('初始化已取消')
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.setAttribute('sandbox', 'allow-scripts')
    this.frame = frame
    frame.src = convertFileSrc('index.html', 'source-sandbox')
    const info = scriptInfo(script)
    const initialized = new Promise<SourceManifest>((resolve, reject) => {
      this.init = {
        resolve: (value) => resolve(value as SourceManifest),
        reject,
        timer: setTimeout(() => this.stop('音源初始化超时'), 5000),
      }
    })
    this.listener = (event) => {
      if (event.source !== frame.contentWindow) return
      if (event.data?.kind === 'sandbox-ready') {
        frame.contentWindow?.postMessage({ kind: 'start', token, harness, script, info }, '*')
        return
      }
      if (event.data?.token !== token) return
      const message = event.data.message
      if (!message || typeof message !== 'object') return
      try {
        assertSourceMessage(message)
      } catch (e) {
        this.stop(errorMessage(e))
        return
      }
      void this.receive(message, script, info)
    }
    window.addEventListener('message', this.listener)
    document.body.append(frame)
    return initialized
  }
  private send(message: unknown) {
    this.frame?.contentWindow?.postMessage(messageSnapshot({ token: this.token, message }), '*')
  }
  private async receive(message: any, script: string, info: Record<string, string>) {
    if (message.kind === 'boot') {
      this.send({ kind: 'load', script, info })
      return
    }
    if (message.kind === 'inited') {
      try {
        const manifest = validateManifest(message.data)
        manifest.name = info.name || '自定义音源'
        this.manifest = manifest
        if (this.init) {
          clearTimeout(this.init.timer)
          this.init.resolve(manifest)
          this.init = null
        }
      } catch (e) {
        this.stop(errorMessage(e))
      }
      return
    }
    if (message.kind === 'error') {
      this.stop(String(message.message).slice(0, 1000))
      return
    }
    if (message.kind === 'response') {
      this.metadataInFlight.delete(message.id)
      const pending = this.pending.get(message.id)
      if (pending) {
        clearTimeout(pending.timer)
        this.pending.delete(message.id)
        if (message.error) pending.reject(new Error(String(message.error)))
        else pending.resolve(message.value)
      }
      return
    }
    if (message.kind === 'cancel-http') {
      const id = `source-${message.id}`
      if (this.requests.delete(id)) void invoke('cancel_request', { requestId: id }).catch(() => {})
      return
    }
    if (message.kind === 'http') {
      const frame = this.frame
      const token = this.token
      const id = String(message.id)
      const requestId = `source-${id}`
      if (id.length > 64 || this.requests.size >= 16) {
        this.send({ kind: 'http-response', id, error: '请求过多' })
        return
      }
      this.requests.add(requestId)
      try {
        const options = message.options ?? {}
        const headers: Record<string, string> = { ...(options.headers ?? {}) }
        let body = options.body
        let bodyBase64 = options.bodyBase64
        if (body != null && bodyBase64 != null)
          throw new Error('请求体不能同时使用 body 和 bodyBase64')
        if (options.form) {
          body = new URLSearchParams(options.form).toString()
          headers['Content-Type'] = 'application/x-www-form-urlencoded'
        } else if (options.formData) {
          if (body != null || bodyBase64 != null)
            throw new Error('multipart 不能与其他请求体同时使用')
          if (Object.keys(headers).some((name) => name.toLowerCase() === 'content-type'))
            throw new Error('multipart Content-Type 由宿主生成')
          const multipart = encodeMultipart(options.formData)
          bodyBase64 = multipart.bodyBase64
          headers['Content-Type'] = multipart.contentType
        } else if (body == null && bodyBase64 == null) {
          body = null
        } else if (body && typeof body === 'object') {
          const bytes = asBytes(body)
          if (bytes) {
            bodyBase64 = toBase64(bytes)
            body = null
          } else body = JSON.stringify(body)
          headers['Content-Type'] ??= 'application/json'
        }
        if (body != null && typeof body !== 'string') throw new Error('不支持的请求体')
        if (bodyBase64 != null && typeof bodyBase64 !== 'string') throw new Error('不支持的请求体')
        const response = await invoke('http_request', {
          requestId,
          request: {
            url: message.url,
            method: options.method ?? 'GET',
            headers,
            body: body ?? null,
            bodyBase64: bodyBase64 ?? null,
            timeoutMs: normalizeTimeout(options.timeout),
          },
        })
        if (this.frame === frame && this.token === token)
          this.send({ kind: 'http-response', id, response })
      } catch (e) {
        if (this.frame === frame && this.token === token) {
          if (
            e &&
            typeof e === 'object' &&
            'code' in e &&
            e.code === 'FAKE_IP_HOST' &&
            'message' in e
          )
            this.onHostApproval(String(e.message))
          this.send({ kind: 'http-response', id, error: errorMessage(e) })
        }
      } finally {
        this.requests.delete(requestId)
      }
    }
  }
  async resolve(track: Track, quality: Quality): Promise<string> {
    const support = this.manifest?.sources[track.source]
    if (!support?.qualitys.includes(quality)) throw new Error('音源未激活或不支持当前平台 / 音质')
    const id = crypto.randomUUID()
    const result = await new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, {
        resolve,
        reject,
        timer: setTimeout(() => this.stop('音源请求超时，请重新激活'), 20000),
      })
      try {
        this.send({
          kind: 'request',
          id,
          data: {
            source: track.source,
            action: 'musicUrl',
            info: {
              type: quality,
              musicInfo: sourceMusicInfo(track),
            },
          },
        })
      } catch (error) {
        const pending = this.pending.get(id)
        if (pending) clearTimeout(pending.timer)
        this.pending.delete(id)
        reject(error)
      }
    })
    return validateAudioUrl(result)
  }
  async getLyrics(track: Track, signal?: AbortSignal) {
    return validateLyrics(await this.metadataRequest(track, 'lyric', signal))
  }
  async getPicture(track: Track, signal?: AbortSignal) {
    return validateAudioUrl(await this.metadataRequest(track, 'pic', signal))
  }
  private metadataRequest(
    track: Track,
    action: 'lyric' | 'pic',
    signal?: AbortSignal,
  ): Promise<unknown> {
    if (!this.manifest?.sources[track.source]?.actions.includes(action))
      return Promise.reject(new Error('音源未声明此元数据能力'))
    if (signal?.aborted) return Promise.reject(new Error('请求已取消'))
    if (this.metadataInFlight.size >= 2)
      return Promise.reject(new Error('音源元数据繁忙，请稍后重试'))
    const id = crypto.randomUUID()
    this.metadataInFlight.add(id)
    return new Promise((resolve, reject) => {
      const finish = (error?: Error, value?: unknown) => {
        const pending = this.pending.get(id)
        if (!pending) return
        clearTimeout(pending.timer)
        this.pending.delete(id)
        signal?.removeEventListener('abort', abort)
        if (error) reject(error)
        else resolve(value)
      }
      const abort = () => finish(new Error('请求已取消'))
      this.pending.set(id, {
        resolve: (value) => {
          signal?.removeEventListener('abort', abort)
          resolve(value)
        },
        reject: (error) => {
          signal?.removeEventListener('abort', abort)
          reject(error)
        },
        timer: setTimeout(() => finish(new Error('元数据请求超时')), 20000),
      })
      signal?.addEventListener('abort', abort, { once: true })
      try {
        this.send({
          kind: 'request',
          id,
          data: {
            source: track.source,
            action,
            info: {
              musicInfo: sourceMusicInfo(track),
            },
          },
        })
      } catch (error) {
        // No worker action started, so this slot must not wait for a response.
        this.metadataInFlight.delete(id)
        finish(error instanceof Error ? error : new Error(errorMessage(error)))
      }
    })
  }
  private stop(reason: string) {
    const error = new Error(reason)
    if (this.init) {
      clearTimeout(this.init.timer)
      this.init.reject(error)
      this.init = null
    }
    for (const p of this.pending.values()) {
      clearTimeout(p.timer)
      p.reject(error)
    }
    this.pending.clear()
    this.metadataInFlight.clear()
    for (const requestId of this.requests)
      void invoke('cancel_request', { requestId }).catch(() => {})
    this.requests.clear()
    if (this.listener) window.removeEventListener('message', this.listener)
    this.listener = null
    this.frame?.remove()
    this.frame = null
    this.manifest = null
    this.token = ''
    this.onStopped()
  }
  dispose() {
    this.stop('音源已停用或重新载入')
  }
}
export const sourceRuntime = new SourceRuntime()
