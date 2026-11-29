import { reactive } from 'vue'
import type { LyricPayload } from '../metadata/types'
import { type Track, errorMessage } from '../../domain/music'
import { resolveLocalUrl, revokeRemoteMedia } from '../../platform/desktop'
import { createPlayer } from './engine'
import { nextIndex, type PlayMode } from './queue'
export const player = reactive({
  queue: [] as Track[],
  index: -1,
  playing: false,
  loading: false,
  progress: 0,
  duration: 0,
  volume: 0.7,
  error: '',
  mode: 'sequence' as PlayMode,
  lyric: '',
  tlyric: '',
  rlyric: '',
  artwork: '',
  lyricsLoading: false,
  artworkLoading: false,
  lyricsError: '',
  artworkError: '',
})
let engine: ReturnType<typeof createPlayer> | null = null
let generation = 0
let resolveOnline: (track: Track) => Promise<string> = async () => {
  throw new Error('请先在设置中激活兼容的自定义音源')
}
export function setOnlineResolver(resolve: typeof resolveOnline) {
  resolveOnline = resolve
}
type MetadataResolvers = {
  lyrics: (track: Track, signal: AbortSignal) => Promise<LyricPayload | null>
  artwork: (track: Track, signal: AbortSignal) => Promise<string | null>
}
let metadataResolvers: MetadataResolvers = { lyrics: async () => null, artwork: async () => null }
let lyricsController: AbortController | null = null
let artworkController: AbortController | null = null
let localLyrics = false
let metadataTrackKey = ''
export function setMetadataResolvers(resolvers: MetadataResolvers) {
  metadataResolvers = resolvers
}
function cancelMetadata() {
  lyricsController?.abort()
  artworkController?.abort()
  player.lyricsLoading = false
  player.artworkLoading = false
}
export async function retryLyrics() {
  const track = currentTrack()
  if (!track || localLyrics) return
  lyricsController?.abort()
  const controller = new AbortController()
  lyricsController = controller
  player.lyricsLoading = true
  player.lyricsError = ''
  try {
    const result = await metadataResolvers.lyrics(track, controller.signal)
    if (!controller.signal.aborted && result) Object.assign(player, result)
  } catch (e) {
    if (!controller.signal.aborted) player.lyricsError = errorMessage(e)
  } finally {
    if (!controller.signal.aborted) player.lyricsLoading = false
  }
}
export async function retryArtwork() {
  const track = currentTrack()
  if (!track) return
  artworkController?.abort()
  const controller = new AbortController()
  artworkController = controller
  player.artworkLoading = true
  player.artworkError = ''
  try {
    const result = await metadataResolvers.artwork(track, controller.signal)
    if (!controller.signal.aborted) player.artwork = result ?? ''
  } catch (e) {
    if (!controller.signal.aborted) player.artworkError = errorMessage(e)
  } finally {
    if (!controller.signal.aborted) player.artworkLoading = false
  }
}
export function setLocalLyrics(text: string) {
  lyricsController?.abort()
  localLyrics = true
  player.lyric = text
  player.tlyric = player.rlyric = ''
  player.lyricsLoading = false
  player.lyricsError = ''
}
export const currentTrack = () => player.queue[player.index]
export function initPlayer() {
  if (engine) return
  const audio = new Audio()
  engine = createPlayer(audio)
  audio.addEventListener('timeupdate', () => {
    player.progress = audio.currentTime
  })
  audio.addEventListener('loadedmetadata', () => {
    player.duration = Number.isFinite(audio.duration) ? audio.duration : 0
  })
  audio.addEventListener('playing', () => {
    player.playing = true
    player.loading = false
  })
  audio.addEventListener('pause', () => {
    player.playing = false
  })
  audio.addEventListener('ended', () => {
    player.playing = false
    player.loading = false
    const index = nextIndex(player.index, player.queue.length, player.mode)
    if (index !== null) void playIndex(index)
  })
  audio.addEventListener('error', () => {
    player.loading = false
    player.playing = false
    player.error = '无法播放此音频，链接可能已失效或格式不受支持'
  })
}
export async function playIndex(index: number) {
  if (!engine || !player.queue[index]) return
  const request = ++generation
  const previousUrl = engine.audio.src
  engine.reset()
  void revokeRemoteMedia(previousUrl).catch(() => {})
  player.playing = false
  player.index = index
  player.progress = 0
  player.duration = 0
  player.loading = true
  player.error = ''
  cancelMetadata()
  const trackKey = `${player.queue[index].source}:${player.queue[index].sourceId}`
  const preserveLocalLyrics = localLyrics && metadataTrackKey === trackKey
  metadataTrackKey = trackKey
  localLyrics = preserveLocalLyrics
  if (!preserveLocalLyrics) player.lyric = player.queue[index].lyric ?? ''
  player.tlyric = player.rlyric = player.artwork = ''
  player.lyricsError = player.artworkError = ''
  try {
    const track = player.queue[index]
    const urlPromise = track.source === 'local' ? resolveLocalUrl(track) : resolveOnline(track)
    void retryLyrics()
    void retryArtwork()
    const url = await urlPromise
    if (request !== generation) {
      void revokeRemoteMedia(url).catch(() => {})
      return
    }
    await engine.play(url)
    if (request !== generation) return
  } catch (e) {
    if (request === generation) {
      player.error = errorMessage(e)
      player.loading = false
      player.playing = false
    }
  }
}
export function playTracks(tracks: Track[], index = 0) {
  player.queue = tracks.map((t) => ({ ...t }))
  void playIndex(index)
}
export async function togglePlay() {
  if (!engine || player.index < 0 || player.loading) return
  const request = generation
  try {
    if (player.playing) engine.pause()
    else if (player.error) await playIndex(player.index)
    else await engine.audio.play()
  } catch (e) {
    if (request === generation) player.error = errorMessage(e)
  }
}
export function skip(step: number) {
  const target = player.index + step
  if (target >= 0 && target < player.queue.length) void playIndex(target)
}
export function seek(seconds: number) {
  engine?.seek(seconds)
}
export function setVolume(value: number) {
  player.volume = value
  engine?.setVolume(value)
}
export function invalidateSourcePlayback() {
  const track = currentTrack()
  if (!track || track.source === 'local') return
  generation++
  cancelMetadata()
  if (engine) {
    const url = engine.audio.src
    engine.reset()
    void revokeRemoteMedia(url).catch(() => {})
  }
  player.playing = false
  player.loading = false
  player.progress = 0
  player.duration = 0
  player.error = '音源已更改，请重新播放以获取链接'
}
export const formatTime = (value: number) =>
  `${Math.floor((value || 0) / 60)}:${String(Math.floor((value || 0) % 60)).padStart(2, '0')}`
