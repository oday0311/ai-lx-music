export type SourceId = 'local' | 'kw' | 'kg' | 'tx' | 'wy' | 'mg'
export type Quality = '128k' | '320k' | 'flac' | 'flac24bit'
export interface Track {
  id: string
  source: SourceId
  sourceId: string
  name: string
  singer: string
  album: string
  duration: number
  localPath?: string
  artwork?: string
  lyric?: string
  sourceData?: Record<string, unknown>
}
export interface Playlist {
  id: string
  name: string
  tracks: Track[]
}
export interface Settings {
  volume: number
  theme: 'light' | 'dark'
  sourceId: string | null
}
export interface LibrarySnapshot {
  version: 1
  playlists: Playlist[]
  settings: Settings
}
export interface SearchPage {
  tracks: Track[]
  total: number
  page: number
  limit: number
}
export interface AppError {
  code: string
  message: string
}
export const defaultLibrary = (): LibrarySnapshot => ({
  version: 1,
  playlists: [{ id: 'favorites', name: '我喜欢的音乐', tracks: [] }],
  settings: { volume: 0.7, theme: 'light', sourceId: null },
})
export const errorMessage = (error: unknown): string =>
  error instanceof Error
    ? error.message
    : typeof error === 'object' && error && 'message' in error
      ? String(error.message)
      : String(error)
