import { invoke } from '@tauri-apps/api/core'
import type { Track } from '../../domain/music'
import type { SourceRuntime } from '../sources/runtime'
import { validateLyrics } from '../sources/protocol'
import type { LyricPayload } from './types'

export function metadataResolvers(options: {
  runtime: SourceRuntime
  active: () => boolean
  onHostApproval: (host: string) => void
}) {
  async function native<T>(
    command: string,
    track: Track,
    signal: AbortSignal,
    extra = {},
  ): Promise<T> {
    if (signal.aborted) throw new Error('请求已取消')
    const requestId = crypto.randomUUID()
    const abort = () => {
      void invoke('cancel_request', { requestId }).catch(() => {})
    }
    signal.addEventListener('abort', abort, { once: true })
    try {
      const value = await invoke<T>(command, { requestId, track, ...extra })
      if (signal.aborted) throw new Error('请求已取消')
      return value
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'FAKE_IP_HOST' && 'message' in e)
        options.onHostApproval(String(e.message))
      throw e
    } finally {
      signal.removeEventListener('abort', abort)
    }
  }
  return {
    async lyrics(track: Track, signal: AbortSignal): Promise<LyricPayload | null> {
      if (track.lyric) return validateLyrics({ lyric: track.lyric })
      if (
        options.active() &&
        options.runtime.manifest?.sources[track.source]?.actions.includes('lyric')
      ) {
        try {
          const result = await options.runtime.getLyrics(track, signal)
          if (result.lyric) return result
        } catch (e) {
          if (signal.aborted || !['kw', 'kg'].includes(track.source)) throw e
        }
      }
      if (signal.aborted) throw new Error('请求已取消')
      if (!['kw', 'kg'].includes(track.source)) return null
      return validateLyrics(await native('fetch_track_lyrics', track, signal))
    },
    async artwork(track: Track, signal: AbortSignal): Promise<string | null> {
      if (track.artwork) {
        try {
          const result = await native<string | null>('fetch_track_artwork', track, signal, {
            url: track.artwork,
          })
          if (result) return result
        } catch (e) {
          if (signal.aborted) throw e
        }
      }
      if (
        options.active() &&
        options.runtime.manifest?.sources[track.source]?.actions.includes('pic')
      ) {
        try {
          const url = await options.runtime.getPicture(track, signal)
          const result = await native<string | null>('fetch_track_artwork', track, signal, { url })
          if (result) return result
        } catch (e) {
          if (signal.aborted || !['kw', 'kg'].includes(track.source)) throw e
        }
      }
      if (signal.aborted) throw new Error('请求已取消')
      if (!['kw', 'kg'].includes(track.source)) return null
      return native<string | null>('fetch_track_artwork', track, signal, { url: null })
    },
  }
}
