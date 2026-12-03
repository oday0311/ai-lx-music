import type { Track } from '../../domain/music'
import { lyricAt, parseLrc, type LyricLine } from '../lyrics/parse'
import type { DesktopPlayerState, LyricStatus } from './types'

interface PlayerProjectionInput {
  queue: Array<Pick<Track, 'id' | 'name' | 'singer'>>
  index: number
  playing: boolean
  loading: boolean
  progress: number
  lyric: string
  lyricsLoading: boolean
  lyricsError: string
}

function bounded(text: string, limit: number) {
  if (text.length <= limit && !/[\uD800-\uDFFF]/u.test(text)) return text
  let result = ''
  let length = 0
  for (const char of text) {
    if (length++ === limit) break
    result += /[\uD800-\uDFFF]/u.test(char) ? '\uFFFD' : char
  }
  return result
}

export function parseDesktopLyrics(text: string): LyricLine[] {
  const lines = parseLrc(text)
  return lines.some((line) => line.text) ? lines : []
}

export function projectDesktopPlayer(
  input: PlayerProjectionInput,
  lines = parseDesktopLyrics(input.lyric),
): DesktopPlayerState {
  const track = input.queue[input.index]
  let lyricStatus: LyricStatus = 'idle'
  if (track) {
    if (input.lyricsLoading) lyricStatus = 'loading'
    else if (input.lyricsError) lyricStatus = 'error'
    else lyricStatus = lines.length ? 'ready' : 'empty'
  }
  const active = lyricStatus === 'ready' ? lyricAt(lines, input.progress) : -1

  return {
    trackId: bounded(track?.id ?? '', 1024),
    title: bounded(track?.name ?? '', 4096),
    singer: bounded(track?.singer ?? '', 4096),
    playing: !!track && input.playing,
    loading: !!track && input.loading,
    canPrevious: !!track && input.index > 0,
    canNext: !!track && input.index < input.queue.length - 1,
    currentLine: bounded(lines[active]?.text ?? '', 4096),
    nextLine: lyricStatus === 'ready' ? bounded(lines[active + 1]?.text ?? '', 4096) : '',
    lyricStatus,
  }
}
