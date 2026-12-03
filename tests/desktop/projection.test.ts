import { expect, it } from 'vitest'
import { projectDesktopPlayer } from '../../src/features/desktop/projection'

const track = { id: 'kw:1', name: 'Song', singer: 'Singer' }
const input = {
  queue: [track, { ...track, id: 'kw:2' }],
  index: 0,
  playing: true,
  loading: false,
  progress: 2,
  lyric: '[00:01]First\n[00:03]Second',
  lyricsLoading: false,
  lyricsError: '',
}

it.each([
  [0, '', 'First'],
  [1, 'First', 'Second'],
  [2, 'First', 'Second'],
  [3, 'Second', ''],
])('projects the current and upcoming lyric at %d seconds', (progress, currentLine, nextLine) => {
  expect(projectDesktopPlayer({ ...input, progress })).toMatchObject({
    currentLine,
    nextLine,
    lyricStatus: 'ready',
  })
})

it.each([
  [{ lyricsLoading: true }, 'loading'],
  [{ lyricsError: 'metadata unavailable' }, 'error'],
  [{ lyric: 'Untimed words' }, 'empty'],
  [{ lyric: '[00:01]\n[00:03] ' }, 'empty'],
])('reports %j without stale lyrics', (state, lyricStatus) => {
  expect(projectDesktopPlayer({ ...input, ...state })).toMatchObject({
    lyricStatus,
    currentLine: '',
    nextLine: '',
  })
})

it('provides no controls for an absent selection, even if a queue exists', () => {
  expect(projectDesktopPlayer({ ...input, index: -1 })).toEqual({
    trackId: '',
    title: '',
    singer: '',
    playing: false,
    loading: false,
    canPrevious: false,
    canNext: false,
    currentLine: '',
    nextLine: '',
    lyricStatus: 'idle',
  })
})

it.each([
  [0, false, true],
  [1, true, false],
])('matches linear skip bounds at index %d', (index, canPrevious, canNext) => {
  expect(projectDesktopPlayer({ ...input, index })).toMatchObject({ canPrevious, canNext })
})

it('bounds all text by Unicode scalar values without splitting emoji', () => {
  const long = '🎵'.repeat(4100)
  const bounded = '🎵'.repeat(4096)
  expect(
    projectDesktopPlayer({
      ...input,
      queue: [{ id: long, name: long, singer: 'A\uD800' + long }],
      lyric: '[00:01]' + long + '\n[00:03]' + long,
    }),
  ).toEqual({
    trackId: '🎵'.repeat(1024),
    title: bounded,
    singer: 'A\uFFFD' + '🎵'.repeat(4094),
    playing: true,
    loading: false,
    canPrevious: false,
    canNext: false,
    currentLine: bounded,
    nextLine: bounded,
    lyricStatus: 'ready',
  })
})
