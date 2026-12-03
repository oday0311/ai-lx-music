import type { SourceId, Quality } from '../../domain/music'
export interface SourceManifest {
  id: string
  name: string
  sources: Partial<Record<SourceId, { actions: string[]; qualitys: Quality[] }>>
}
export function validateManifest(input: unknown): SourceManifest {
  if (
    !input ||
    typeof input !== 'object' ||
    !('sources' in input) ||
    !input.sources ||
    typeof input.sources !== 'object'
  )
    throw new Error('音源没有提供有效的初始化信息')
  const sources: SourceManifest['sources'] = {}
  for (const [id, value] of Object.entries(input.sources)) {
    if (!['kw', 'kg', 'tx', 'wy', 'mg', 'local'].includes(id)) continue
    const v = value as any
    if (v?.type !== 'music' || !Array.isArray(v.actions) || !Array.isArray(v.qualitys))
      throw new Error('音源能力声明无效')
    const actions = v.actions.filter((x: unknown) =>
      ['musicUrl', 'lyric', 'pic'].includes(String(x)),
    )
    const qualitys = v.qualitys.filter((x: unknown) =>
      ['128k', '320k', 'flac', 'flac24bit'].includes(String(x)),
    )
    if (actions.includes('musicUrl')) sources[id as SourceId] = { actions, qualitys }
  }
  if (!Object.keys(sources).length) throw new Error('该音源未声明可用的 musicUrl 能力')
  return { id: 'custom', name: '自定义音源', sources }
}
export function validateAudioUrl(input: unknown): string {
  if (typeof input !== 'string' || input.length > 8192) throw new Error('音源没有返回有效音频链接')
  const url = new URL(input)
  const host = url.hostname.toLowerCase()
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    host === 'localhost' ||
    host === '[::1]' ||
    host.endsWith('.localhost') ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
  )
    throw new Error('音源返回的链接不可用')
  return url.href
}
export const scriptInfo = (script: string) =>
  Object.fromEntries(
    ['name', 'description', 'version', 'author', 'homepage'].map((key) => [
      key,
      script.match(new RegExp(`@${key}\\s+([^\\r\\n]+)`))?.[1].trim() ?? '',
    ]),
  ) as Record<string, string>

export function assertSourceMessage(message: unknown): void {
  if (
    !message ||
    typeof message !== 'object' ||
    !('kind' in message) ||
    !['inited', 'error', 'response', 'http', 'cancel-http'].includes(String(message.kind))
  )
    throw new Error('音源发送了不支持的消息')
  const seen = new Set<object>()
  let characters = 0
  let fields = 0
  const visit = (value: unknown, depth: number): void => {
    if (depth > 10 || fields > 2048) throw new Error('音源消息结构过大')
    if (typeof value === 'string') {
      characters += value.length
      if (characters > 2 * 1024 * 1024) throw new Error('音源消息超过 2 MB')
      return
    }
    if (value === null || typeof value !== 'object') return
    if (value instanceof ArrayBuffer) {
      if (value.byteLength > 2 * 1024 * 1024) throw new Error('音源消息超过 2 MB')
      characters += value.byteLength
      return
    }
    if (ArrayBuffer.isView(value)) {
      if (value.byteLength > 2 * 1024 * 1024) throw new Error('音源消息超过 2 MB')
      characters += value.byteLength
      return
    }
    const prototype = Object.getPrototypeOf(value)
    if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null)
      throw new Error('音源消息包含不支持的数据类型')
    if (Array.isArray(value) && value.length > 2048) throw new Error('音源消息数组过大')
    if (seen.has(value)) throw new Error('音源消息包含循环引用')
    seen.add(value)
    for (const [key, entry] of Object.entries(value)) {
      fields++
      characters += key.length
      visit(entry, depth + 1)
    }
    seen.delete(value)
  }
  visit(message, 0)
}

export function validateLyrics(input: unknown): import('../metadata/types').LyricPayload {
  if (!input || typeof input !== 'object') throw new Error('音源没有返回有效歌词')
  const value = input as Record<string, unknown>
  const result = { lyric: '', tlyric: '', rlyric: '' }
  for (const key of ['lyric', 'tlyric', 'rlyric'] as const) {
    const entry = value[key] ?? ''
    if (typeof entry !== 'string' || entry.length > (key === 'lyric' ? 51200 : 5120))
      throw new Error('音源歌词格式或长度无效')
    result[key] = entry
  }
  return result
}
