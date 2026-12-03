export type DesktopAction = 'toggle' | 'previous' | 'next'
export type LyricStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error'

export interface DesktopSettings {
  closeToTray: boolean
  globalShortcuts: boolean
  lyricsVisible: boolean
  lyricsPosition: { x: number; y: number } | null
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
  trackId: string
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
