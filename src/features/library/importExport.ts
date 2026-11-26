import type { LibrarySnapshot } from '../../domain/music'
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown, max = 4096): v is string => typeof v === 'string' && v.length <= max
export function parseLibraryJson(input: string): LibrarySnapshot {
  if (input.length > 16 * 1024 * 1024) throw new Error('备份文件超过 16 MB')
  const value: unknown = JSON.parse(input)
  if (
    !object(value) ||
    value.version !== 1 ||
    !Array.isArray(value.playlists) ||
    !object(value.settings)
  )
    throw new Error('不支持的备份格式')
  const settings = value.settings
  if (
    typeof settings.volume !== 'number' ||
    !Number.isFinite(settings.volume) ||
    settings.volume < 0 ||
    settings.volume > 1 ||
    !['light', 'dark'].includes(String(settings.theme)) ||
    !(settings.sourceId === null || text(settings.sourceId, 200))
  )
    throw new Error('无效的设置')
  const ids = new Set<string>()
  for (const p of value.playlists) {
    if (
      !object(p) ||
      !text(p.id, 200) ||
      !p.id ||
      ids.has(p.id) ||
      !text(p.name, 100) ||
      !p.name.trim() ||
      !Array.isArray(p.tracks)
    )
      throw new Error('无效或重复的歌单')
    ids.add(p.id)
    const tracks = new Set<string>()
    for (const t of p.tracks) {
      if (
        !object(t) ||
        !text(t.id, 512) ||
        !t.id ||
        !text(t.sourceId, 512) ||
        !t.sourceId ||
        !['local', 'kw', 'kg', 'tx', 'wy', 'mg'].includes(String(t.source)) ||
        !text(t.name) ||
        !text(t.singer) ||
        !text(t.album) ||
        typeof t.duration !== 'number' ||
        !Number.isFinite(t.duration) ||
        t.duration < 0
      )
        throw new Error('无效的歌曲信息')
      for (const key of ['localPath', 'artwork', 'lyric'])
        if (t[key] !== undefined && !text(t[key], key === 'lyric' ? 100000 : 4096))
          throw new Error('无效的歌曲扩展信息')
      if (t.sourceData !== undefined && !object(t.sourceData)) throw new Error('无效的平台数据')
      const key = `${t.source}:${t.sourceId}`
      if (tracks.has(key)) throw new Error('歌单包含重复歌曲')
      tracks.add(key)
    }
  }
  return value as unknown as LibrarySnapshot
}
export const serializeLibrary = (value: LibrarySnapshot) =>
  JSON.stringify(parseLibraryJson(JSON.stringify(value)), null, 2)
