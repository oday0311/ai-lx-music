import { invoke, convertFileSrc, isTauri } from '@tauri-apps/api/core'
import type { LibrarySnapshot, Track } from '../domain/music'
export const native = isTauri()
export const health = () => invoke<string>('health')
export const loadLibrary = () => invoke<LibrarySnapshot>('load_library')
export const saveLibrary = (snapshot: LibrarySnapshot) => invoke<void>('save_library', { snapshot })
export const importLocalTracks = () => invoke<Track[]>('import_local_tracks')
export const resolveLocalUrl = async (track: Track) =>
  convertFileSrc(await invoke<string>('resolve_local_path', { path: track.localPath }))
export const importBackup = () => invoke<LibrarySnapshot | null>('import_backup')
export const exportBackup = (snapshot: LibrarySnapshot) =>
  invoke<boolean>('export_backup', { snapshot })
export const importLyric = () => invoke<string | null>('import_lyric')
export const importScript = () => invoke<string | null>('import_script')
export const loadScript = () => invoke<string | null>('load_script')
export const saveScript = (script: string) => invoke<void>('save_script', { script })

export const registerRemoteMedia = (url: string) => invoke<string>('register_remote_media', { url })
export const revokeRemoteMedia = (url: string) =>
  /^http:\/\/127\.0\.0\.1:\d+\/audio\//.test(url)
    ? invoke<void>('revoke_remote_media', { url })
    : Promise.resolve()

export const downloadSourceScript = (name: string) =>
  invoke<{ script: string; url: string }>('download_source_script', { name })
