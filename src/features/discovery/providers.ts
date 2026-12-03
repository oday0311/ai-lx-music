// Platform field mappings adapted from LX Music Desktop (lyswhut and contributors).
import { invoke } from '@tauri-apps/api/core'
import type { Track } from '../../domain/music'
import type {
  DiscoverySource,
  DiscoveryOperation,
  DiscoverySort,
  DiscoveryItem,
  ItemPage,
  SongPage,
} from './types'
const decode = (value: unknown): string => {
  const el = document.createElement('textarea')
  el.innerHTML = String(value ?? '')
  return el.value
}
function description(value: unknown): string {
  if (typeof value !== 'string') return ''
  const template = document.createElement('template')
  template.innerHTML = value
  template.content.querySelectorAll('script, style').forEach((node) => node.remove())
  template.content.querySelectorAll('br').forEach((node) => node.replaceWith('\n'))
  return template.content.textContent ?? ''
}
const number = (value: unknown): number | undefined => {
  if (value === undefined || value === null || value === '') return
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}
export function safeArtwork(value: unknown): string | undefined {
  try {
    const u = new URL(String(value ?? '').replace('{size}', '240'))
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return
    if (
      ![
        'kugou.com',
        'kgimg.com',
        'kuwo.cn',
        'gtimg.cn',
        'music.163.com',
        '126.net',
        'migu.cn',
      ].some((h) => u.hostname === h || u.hostname.endsWith('.' + h))
    )
      return
    u.protocol = 'https:'
    return u.href
  } catch {
    return
  }
}
function check(raw: any, source: DiscoverySource) {
  if (
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw) ||
    (source === 'kg' && (raw.status !== 1 || (raw.errcode !== undefined && raw.errcode !== 0))) ||
    (source === 'kw' &&
      ((raw.code !== undefined && raw.code !== 200) ||
        (raw.result !== undefined && raw.result !== 'ok')))
  )
    throw new Error('平台返回错误或访问受限，请稍后重试')
}
function rows(value: unknown): any[] {
  if (!Array.isArray(value)) throw new Error('平台返回格式变化，请稍后重试')
  return value
}
function platformRows(
  source: DiscoverySource,
  operation: 'playlists' | 'boards',
  data: any,
): any[] {
  if (source === 'kw') return rows(operation === 'playlists' ? data.data?.data : data.child)
  if (source === 'kg') return rows(operation === 'playlists' ? data.special_db : data.data?.info)
  if (source === 'tx') {
    const content =
      data.playlist?.data?.FeedRsp?.List ??
      data.playlist?.data?.content?.v_item ??
      data.data?.content
    return rows(operation === 'playlists' ? content : (data.data?.topList ?? data.topList)).map(
      (row: any) => row.Playlist ?? row,
    )
  }
  if (source === 'wy')
    return rows(operation === 'playlists' ? data.playlists : (data.list ?? data.playlists))
  const content = data.data?.contents ?? data.data?.contentItemList?.[1]?.itemList
  if (operation === 'playlists') {
    const collect = (items: any[]): any[] =>
      items.flatMap((item) =>
        Array.isArray(item.contents)
          ? collect(item.contents)
          : item.resType === undefined || String(item.resType) === '2021'
            ? [item]
            : [],
      )
    return collect(rows(content))
  }
  return rows(data.list ?? content)
}
const stable = (v: unknown) =>
  v !== null && v !== undefined && String(v) !== '' && String(v) !== '0' ? String(v) : ''
export function normalizeItems(
  source: DiscoverySource,
  operation: 'playlists' | 'boards',
  raw: unknown,
  page: number,
): ItemPage {
  const d = raw as any
  check(d, source)
  let list: any[], total: number | undefined
  if (operation === 'playlists') {
    list = platformRows(source, operation, d)
    total =
      source === 'kw'
        ? number(d.data?.total)
        : number(d.total ?? d.data?.total ?? d.data?.totalCount)
  } else list = platformRows(source, operation, d)
  const seen = new Set<string>()
  const items: DiscoveryItem[] = []
  const visible =
    source === 'mg' && operation === 'playlists' ? list.slice((page - 1) * 20, page * 20) : list
  for (const row of visible) {
    if (
      source === 'kw' &&
      (operation === 'playlists' ? String(row.digest) !== '8' : String(row.source) !== '1')
    )
      continue
    if (source === 'kg' && operation === 'boards' && Number(row.isvol) !== 1) continue
    const id = stable(
      operation === 'playlists'
        ? source === 'kw'
          ? row.id
          : source === 'kg'
            ? row.specialid
            : source === 'tx'
              ? (row.basic?.tid ?? row.tid)
              : source === 'wy'
                ? row.id
                : (row.resId ?? row.id)
        : source === 'kw'
          ? row.sourceid
          : source === 'kg'
            ? row.rankid
            : source === 'tx'
              ? (row.id ?? row.topid)
              : source === 'wy'
                ? row.id
                : (row.rankId ?? row.id),
    )
    if (!/^\d+$/.test(id) || seen.has(id)) continue
    seen.add(id)
    items.push({
      id,
      name:
        decode(
          row.name ??
            row.specialname ??
            row.rankname ??
            row.basic?.title ??
            row.topTitle ??
            row.txt,
        ) || '未命名',
      description: description(row.desc ?? row.intro ?? row.info ?? row.basic?.desc ?? row.txt2),
      author: decode(
        row.uname ?? row.nickname ?? row.creator?.nickname ?? row.basic?.creator?.nick,
      ),
      artwork: safeArtwork(
        row.img ?? row.pic ?? row.imgurl ?? row.coverImgUrl ?? row.basic?.cover?.medium_url,
      ),
    })
  }
  return {
    items,
    page,
    total,
    hasMore:
      page < 1000 &&
      operation === 'playlists' &&
      (source === 'mg' ? list.length > page * 20 : list.length >= 20) &&
      (total === undefined || page * 20 < total),
  }
}
function kuwoTypes(row: Record<string, unknown>): { type: string; size: string }[] {
  const seen = new Set<string>()
  return String(row.N_MINFO ?? row.n_minfo ?? '')
    .split(';')
    .flatMap((info) => {
      const match = info.match(/level:(\w+),bitrate:(\d+),format:(\w+),size:([\w.]+)/)
      const type =
        match &&
        ({ 128: '128k', 320: '320k', 2000: 'flac', 4000: 'flac24bit' } as Record<string, string>)[
          match[2]
        ]
      if (!match || !type || seen.has(type)) return []
      seen.add(type)
      return [{ type, size: match[4].toUpperCase() }]
    })
}
function platformTypes(
  source: DiscoverySource,
  row: any,
): { type: string; size?: string; hash?: string }[] {
  if (source === 'tx') {
    const file = row.file ?? row
    return [
      ['128k', file.size_128mp3 ?? file.size128, file.media_mid ?? file.strMediaMid],
      ['320k', file.size_320mp3 ?? file.size320, file.media_mid ?? file.strMediaMid],
      ['flac', file.size_flac ?? file.sizeflac, file.media_mid ?? file.strMediaMid],
      ['flac24bit', file.size_hires, file.media_mid],
    ]
      .filter(([, size]) => Number(size) > 0)
      .map(([type, size, hash]) => ({
        type: String(type),
        size: String(size),
        hash: String(hash ?? ''),
      }))
  }
  if (source === 'wy') {
    const privilege = row.privilege
    const maxbr = Number(privilege?.maxbr ?? 0)
    return [
      ['128k', row.l?.size, maxbr >= 128000],
      ['320k', row.h?.size, maxbr >= 320000],
      ['flac', row.sq?.size, maxbr >= 999000],
      ['flac24bit', row.hr?.size, privilege?.maxBrLevel === 'hires'],
    ]
      .filter(([, size, available]) => available && size)
      .map(([type, size]) => ({ type: String(type), size: String(size) }))
  }
  if (source === 'mg') {
    const names: Record<string, string> = { PQ: '128k', HQ: '320k', SQ: 'flac', ZQ24: 'flac24bit' }
    return (Array.isArray(row.audioFormats) ? row.audioFormats : [])
      .filter((item: any) => names[item.formatType])
      .map((item: any) => ({
        type: names[item.formatType],
        size: String(item.size ?? item.androidSize ?? ''),
      }))
  }
  return []
}
export function normalizeTracks(
  source: DiscoverySource,
  operation: 'playlist' | 'board',
  raw: unknown,
  page: number,
): SongPage {
  const d = raw as any
  let meta: any, songs: any[], total: number | undefined
  if (source === 'kg') {
    const s = operation === 'playlist' ? d?.songs : d
    meta = operation === 'playlist' ? d?.info : d
    check(s, source)
    check(meta, source)
    songs = rows(s.data?.info)
    total = number(s.data.total)
    meta = meta.data
  } else if (source === 'kw') {
    check(d, source)
    songs = rows(d.musiclist)
    meta = d
    total = number(d.total ?? d.num)
  } else if (source === 'tx') {
    check(d, source)
    songs = rows(d.songlist ?? d.cdlist?.[0]?.songlist ?? d.data?.songlist).map(
      (row: any) => row.data ?? row,
    )
    meta = d.dirinfo ?? d.cdlist?.[0] ?? d.topinfo ?? d
    total = number(d.total_song_num ?? d.cdlist?.[0]?.songnum ?? d.data?.total)
  } else if (source === 'wy') {
    check(d, source)
    songs = rows(d.playlist?.tracks ?? d.result?.tracks ?? d.tracks)
    meta = d.playlist ?? d.result ?? d
    total = number(meta.trackCount ?? d.total)
  } else {
    check(d, source)
    const songPayload = d.songs ?? d
    songs = rows(
      songPayload.data?.songList ??
        songPayload.columnInfo?.contents?.map((x: any) => x.objectInfo) ??
        songPayload.songList,
    )
    meta = d.info?.data ?? songPayload.data ?? songPayload.columnInfo ?? songPayload
    total = number(meta.totalCount ?? songPayload.total)
  }
  const completeResponse = source === 'wy' || (source === 'mg' && operation === 'board')
  const returnedCount = songs.length
  if (completeResponse) {
    total ??= returnedCount
    songs = songs.slice((page - 1) * 30, page * 30)
  }
  const tracks: Track[] = []
  const seen = new Set<string>()
  for (const row of songs) {
    const id = stable(
      source === 'kw'
        ? row.id
        : source === 'kg'
          ? stable(row.audio_id) || row.hash
          : source === 'tx'
            ? (row.mid ?? row.songmid ?? row.id ?? row.songid)
            : source === 'wy'
              ? row.id
              : (row.copyrightId ?? row.songId ?? row.id),
    )
    if (!id || seen.has(id)) continue
    seen.add(id)
    const filename = decode(row.filename)
    const sep = filename.indexOf(' - ')
    const name =
      source === 'kw'
        ? decode(row.name).trim() || '未知歌曲'
        : source === 'kg'
          ? decode(row.songname).trim() ||
            (sep >= 0 ? filename.slice(sep + 3).trim() : filename.trim()) ||
            '未知歌曲'
          : decode(row.title ?? row.songname ?? row.name ?? row.songName).trim() || '未知歌曲'
    const singer =
      source === 'kw'
        ? decode(row.artist)
        : source === 'kg'
          ? (Array.isArray(row.authors)
              ? row.authors
                  .map((a: any) => decode(a.author_name).trim())
                  .filter(Boolean)
                  .join('、')
              : '') || (sep >= 0 ? filename.slice(0, sep).trim() : '')
          : Array.isArray(row.singer ?? row.ar ?? row.artists ?? row.singerList)
            ? (row.singer ?? row.ar ?? row.artists ?? row.singerList)
                .map((s: any) => decode(s.name ?? s))
                .join('、')
            : decode(row.singer ?? row.artist ?? row.singerName ?? '')
    const duration =
      number(
        source === 'kw'
          ? (row.song_duration ?? row.duration)
          : source === 'wy'
            ? Number(row.dt ?? row.duration ?? 0) / 1000
            : (row.duration ?? row.interval),
      ) ?? 0
    const album = decode(
      row.album?.name ?? row.album ?? row.albumname ?? row.album_name ?? row.remark,
    )
    const types =
      source === 'kg'
        ? ['128k', '320k', 'flac', 'flac24bit']
            .map((type, i) => ({ type, hash: row[['hash', '320hash', 'sqhash', 'hash_high'][i]] }))
            .filter((t) => t.hash)
        : source === 'kw'
          ? kuwoTypes(row)
          : platformTypes(source, row)
    tracks.push({
      id: `${source}:${id}`,
      source,
      sourceId: id,
      name,
      singer,
      album,
      duration,
      sourceData: {
        name,
        singer,
        source,
        songmid:
          source === 'kg' ? row.audio_id : source === 'mg' ? (row.songId ?? row.id ?? id) : id,
        copyrightId: source === 'mg' ? row.copyrightId : undefined,
        albumId: row.albumid ?? row.album_id ?? row.al?.id ?? row.album?.id ?? row.albumId,
        albumName: album,
        interval: `${Math.floor(duration / 60)}:${String(Math.floor(duration % 60)).padStart(2, '0')}`,
        hash: row.hash ?? row.file?.media_mid,
        albumAudioId: row.album_audio_id,
        types,
        _types: Object.fromEntries(types.map(({ type, ...data }) => [type, data])),
        raw: row,
      },
    })
  }
  return {
    id: '',
    name: decode(meta.title ?? meta.name ?? meta.specialname ?? meta.rankname) || '歌曲列表',
    description: description(
      meta.desc ??
        meta.description ??
        (typeof meta.info === 'string'
          ? meta.info
          : typeof meta.intro === 'string'
            ? meta.intro
            : ''),
    ),
    author: decode(meta.host_nick ?? meta.creator?.nickname ?? meta.uname ?? meta.nickname),
    artwork: safeArtwork(meta.pic ?? meta.imgurl ?? meta.img),
    tracks,
    page,
    limit: 30,
    total,
    hasMore:
      page < 1000 &&
      (completeResponse ? page * 30 < returnedCount : songs.length >= 30) &&
      (total === undefined || page * 30 < total),
  }
}
export async function discoveryRequest(
  source: DiscoverySource,
  operation: DiscoveryOperation,
  id: string,
  sort: DiscoverySort,
  page: number,
  signal: AbortSignal,
): Promise<unknown> {
  const requestId = crypto.randomUUID()
  const cancel = () => {
    void invoke('cancel_request', { requestId }).catch(() => {})
  }
  if (signal.aborted) throw new DOMException('已取消', 'AbortError')
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const result = await invoke('discovery_request', {
      requestId,
      source,
      operation,
      id,
      sort,
      page,
    })
    if (signal.aborted) throw new DOMException('已取消', 'AbortError')
    return result
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}
export const getPlaylists = async (
  source: DiscoverySource,
  sort: DiscoverySort,
  page: number,
  signal: AbortSignal,
) =>
  normalizeItems(
    source,
    'playlists',
    await discoveryRequest(source, 'playlists', '', sort, page, signal),
    page,
  )
export const getBoards = async (source: DiscoverySource, signal: AbortSignal) =>
  normalizeItems(
    source,
    'boards',
    await discoveryRequest(source, 'boards', '', 'recommend', 1, signal),
    1,
  )
export const getPlaylist = async (
  source: DiscoverySource,
  id: string,
  page: number,
  signal: AbortSignal,
) =>
  normalizeTracks(
    source,
    'playlist',
    await discoveryRequest(source, 'playlist', id, 'recommend', page, signal),
    page,
  )
export const getBoard = async (
  source: DiscoverySource,
  id: string,
  page: number,
  signal: AbortSignal,
) =>
  normalizeTracks(
    source,
    'board',
    await discoveryRequest(source, 'board', id, 'recommend', page, signal),
    page,
  )
