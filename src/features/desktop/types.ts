export type DesktopAction = 'toggle' | 'previous' | 'next'
export type LyricStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error'

export interface DesktopSettings {
  closeToTray: boolean
  globalShortcuts: boolean
  lyricsVisible: boolean
  lyricsPositionPoints?: { x: number; y: number } | null
  lyricsPosition?: { x: number; y: number } | null
}

export type DesktopSettingsPatch = Partial<
  Pick<DesktopSettings, 'closeToTray' | 'globalShortcuts' | 'lyricsVisible'>
>

export interface DesktopStatus {
  settings: DesktopSettings
  trayAvailable: boolean
  shortcutsActive: boolean
  error: string | null
}

export interface DesktopPlayerState {
  hasTrack: boolean
  title: string
  singer: string
  playing: boolean
  loading: boolean
  canPrevious: boolean
  canNext: boolean
  currentLine: string
  nextLine: string
  lyricStatus: LyricStatus
}

export interface DesktopLyricsSnapshot {
  revision: number
  state: DesktopPlayerState
}
