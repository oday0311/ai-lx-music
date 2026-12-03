// Response field mappings adapted from LX Music Desktop, lyswhut and contributors.
import { invoke } from '@tauri-apps/api/core'
import { miguAudioTypes } from '../sources/music-info'
import type { SearchPage, Track, SourceId } from '../../domain/music'
export const providers = [
  { id: 'kw', name: '酷我音乐' },
  { id: 'kg', name: '酷狗音乐' },
  { id: 'tx', name: 'QQ 音乐' },
  { id: 'wy', name: '网易云音乐' },
  { id: 'mg', name: '咪咕音乐' },
] as const
function decode(value: unknown): string {
  const area = document.createElement('textarea')
  area.innerHTML = String(value ?? '')
  return area.value
}
function durationSeconds(value: unknown): number {
  if (typeof value === 'string' && value.includes(':')) {
    const [minutes, seconds] = value.split(':').map(Number)
    if (Number.isFinite(minutes) && Number.isFinite(seconds)) return minutes * 60 + seconds
  }
  return Number(value) || 0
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
  } else if (source === 'tx') {
    if (data?.code !== 0 || !Array.isArray(data?.data?.song?.list))
      throw new Error('QQ 音乐搜索返回格式变化或访问受限')
    rows = data.data.song.list
    total = Number(data.data.song.totalnum ?? 0)
  } else if (source === 'wy') {
    const result = data?.result ?? data?.data
    if (data?.code !== 200 || !Array.isArray(result?.songs))
      throw new Error('网易云搜索返回格式变化或访问受限')
    rows = result.songs
    total = Number(result.songCount ?? result.totalCount ?? 0)
  } else if (source === 'mg') {
    if (data?.code !== '000000' || !Array.isArray(data?.songResultData?.resultList))
      throw new Error('咪咕搜索返回格式变化或访问受限')
    rows = data.songResultData.resultList.flatMap((group: any) =>
      Array.isArray(group) ? group : [],
    )
    total = Number(data.songResultData.totalCount ?? 0)
  } else throw new Error('该平台搜索尚未迁移')
  const ids = new Set<string>()
  for (const row of rows) {
    const sourceId = String(
      source === 'kw'
        ? String(row.MUSICRID ?? '').replace(/^MUSIC_/, '')
        : source === 'kg'
          ? (row.Audioid ?? row.FileHash ?? '')
          : source === 'tx'
            ? (row.mid ?? row.songmid ?? row.id ?? row.songid ?? '')
            : source === 'wy'
              ? (row.id ?? '')
              : (row.copyrightId ?? row.songId ?? ''),
    )
    if (!sourceId || ids.has(sourceId)) continue
    ids.add(sourceId)
    const name = decode(
      source === 'kw'
        ? row.SONGNAME
        : source === 'kg'
          ? (row.OriSongName ?? row.SongName)
          : (row.name ?? row.title ?? row.songname),
    )
    const singer = decode(
      source === 'kw'
        ? row.ARTIST
        : source === 'kg' && Array.isArray(row.Singers)
          ? row.Singers.map((s: any) => s.name).join('、')
          : source === 'kg'
            ? row.SingerName
            : Array.isArray(row.singer ?? row.ar ?? row.singerList)
              ? (row.singer ?? row.ar ?? row.singerList).map((s: any) => s.name ?? s).join('、')
              : (row.singer ?? row.SingerName ?? ''),
    )
    const duration = Math.max(
      0,
      durationSeconds(
        source === 'kw'
          ? row.DURATION
          : source === 'kg'
            ? row.Duration
            : source === 'wy'
              ? Number(row.dt ?? 0) / 1000
              : (row.interval ?? row.duration),
      ),
    )
    const album = decode(
      source === 'kw'
        ? row.ALBUM
        : source === 'kg'
          ? row.AlbumName
          : typeof row.al === 'object'
            ? row.al?.name
            : typeof row.album === 'object'
              ? row.album?.name
              : (row.album ?? row.albumname),
    )
    const types =
      source === 'kg'
        ? ['128k', '320k', 'flac', 'flac24bit']
            .map((type, i) => ({
              type,
              hash: row[['FileHash', 'HQFileHash', 'SQFileHash', 'ResFileHash'][i]],
            }))
            .filter((t) => t.hash)
        : source === 'tx'
          ? ['128k', '320k', 'flac']
              .map((type, i) => ({
                type,
                size:
                  row.file?.[['size_128mp3', 'size_320mp3', 'size_flac'][i]] ??
                  row[['size128', 'size320', 'sizeflac'][i]],
                hash: row.file?.media_mid ?? row.media_mid ?? row.strMediaMid,
              }))
              .filter((entry) => Number(entry.size) > 0)
              .map(({ type, hash }) => ({ type, hash }))
          : source === 'mg'
            ? miguAudioTypes(row.audioFormats)
            : []
    const sourceData = {
      name,
      singer,
      source,
      songmid:
        source === 'kg' ? row.Audioid : source === 'mg' ? (row.songId ?? sourceId) : sourceId,
      copyrightId: source === 'mg' ? row.copyrightId : undefined,
      albumId:
        source === 'kw'
          ? row.ALBUMID
          : source === 'wy'
            ? row.al?.id
            : (row.AlbumID ?? row.albumId ?? row.albumid),
      albumName: album,
      interval: `${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, '0')}`,
      hash: row.FileHash,
      albumAudioId: row.MixSongID,
      types,
      _types: Object.fromEntries(types.map(({ type, ...data }) => [type, data])),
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
