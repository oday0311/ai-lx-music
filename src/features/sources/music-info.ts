import type { Quality } from '../../domain/music'

export function miguAudioTypes(formats: unknown): { type: Quality; size: string }[] {
  const names = new Map<string, Quality>([
    ['PQ', '128k'],
    ['HQ', '320k'],
    ['SQ', 'flac'],
    ['ZQ24', 'flac24bit'],
  ])
  if (!Array.isArray(formats)) return []
  return formats.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    const type = names.get(entry.formatType)
    if (!type) return []
    return [
      { type, size: String(entry.asize ?? entry.isize ?? entry.size ?? entry.androidSize ?? '') },
    ]
  })
}
