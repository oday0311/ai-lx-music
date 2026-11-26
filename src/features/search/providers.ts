// Response field mappings adapted from LX Music Desktop, lyswhut and contributors.
import { invoke } from '@tauri-apps/api/core'
import type { SearchPage, Track, SourceId } from '../../domain/music'
export const providers = [
  { id: 'kw', name: '酷我音乐' },
  { id: 'kg', name: '酷狗音乐' },
] as const
function decode(value: unknown): string {
  const area = document.createElement('textarea')
  area.innerHTML = String(value ?? '')
  return area.value
}
export function normalizeSearch(source: SourceId, raw: unknown, page: number): SearchPage {
  const data = raw as Record<string, any>
  const tracks: Track[] = []
  let rows: any[], total: number
  if (source === 'kw') {
    if (!Array.isArray(data?.abslist)) throw new Error('酷我搜索返回格式变化或访问受限')
    rows = data.abslist
    total = Number(data.TOTAL ?? 0)
  } else if (source === 'kg') {
    if (data?.error_code !== 0 || !Array.isArray(data?.data?.lists))
      throw new Error('酷狗搜索返回格式变化或访问受限')
    rows = data.data.lists
    total = Number(data.data.total ?? 0)
  } else throw new Error('该平台搜索尚未迁移')
  const ids = new Set<string>()
  for (const row of rows) {
    const sourceId = String(
      source === 'kw'
        ? String(row.MUSICRID ?? '').replace(/^MUSIC_/, '')
        : (row.Audioid ?? row.FileHash ?? ''),
    )
    if (!sourceId || ids.has(sourceId)) continue
    ids.add(sourceId)
    const name = decode(source === 'kw' ? row.SONGNAME : (row.OriSongName ?? row.SongName))
    const singer = decode(
      source === 'kw'
        ? row.ARTIST
        : Array.isArray(row.Singers)
          ? row.Singers.map((s: any) => s.name).join('、')
          : row.SingerName,
    )
    const duration = Math.max(0, Number(source === 'kw' ? row.DURATION : row.Duration) || 0)
    const album = decode(source === 'kw' ? row.ALBUM : row.AlbumName)
    const types =
      source === 'kg'
        ? ['128k', '320k', 'flac', 'flac24bit']
            .map((type, i) => ({
              type,
              hash: row[['FileHash', 'HQFileHash', 'SQFileHash', 'ResFileHash'][i]],
            }))
            .filter((t) => t.hash)
        : []
    const sourceData = {
      name,
      singer,
      source,
      songmid: source === 'kg' ? row.Audioid : sourceId,
      albumId: source === 'kw' ? row.ALBUMID : row.AlbumID,
      albumName: album,
      interval: `${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, '0')}`,
      hash: row.FileHash,
      albumAudioId: row.MixSongID,
      types,
      _types: Object.fromEntries(types.map((t) => [t.type, { hash: t.hash }])),
      raw: row,
    }
    tracks.push({
      id: `${source}:${sourceId}`,
      source,
      sourceId,
      name,
      singer,
      album,
      duration,
      sourceData,
    })
  }
  return { tracks, total: Number.isFinite(total) ? total : tracks.length, page, limit: 30 }
}
export async function searchMusic(
  source: SourceId,
  query: string,
  page: number,
  signal: AbortSignal,
): Promise<SearchPage> {
  const requestId = crypto.randomUUID()
  const cancel = () => {
    void invoke('cancel_request', { requestId }).catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    if (signal.aborted) throw new DOMException('已取消', 'AbortError')
    const result = await invoke('search_music', { requestId, source, query, page })
    return normalizeSearch(source, result, page)
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}
