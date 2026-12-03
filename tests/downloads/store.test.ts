import { afterEach, expect, it, vi } from 'vitest'
import type { Track } from '../../src/domain/music'

const startDownload = vi.fn(async () => null)
const cancelDownload = vi.fn(async () => undefined)
const resumeDownload = vi.fn(async () => undefined)
const clearDownload = vi.fn(async () => undefined)
vi.mock('../../src/platform/desktop', () => ({
  startDownload,
  cancelDownload,
  resumeDownload,
  clearDownload,
  loadDownloads: vi.fn(async () => []),
}))
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => vi.fn()) }))

const track: Track = {
  id: 'kw:1',
  source: 'kw',
  sourceId: '1',
  name: 'Song',
  singer: 'Singer',
  album: '',
  duration: 0,
}
afterEach(() => vi.clearAllMocks())

it('starts a download with the resolved online URL', async () => {
  const { downloadTrack } = await import('../../src/features/downloads/store')
  await downloadTrack(track, 'https://example.com/song.mp3')
  expect(startDownload).toHaveBeenCalledWith(
    expect.stringContaining('download:kw:1:'),
    track,
    'https://example.com/song.mp3',
  )
})

it('forwards cancel and clear actions to the native manager', async () => {
  const { cancelDownload: cancel, clearDownload: clear } =
    await import('../../src/features/downloads/store')
  await cancel('download:1')
  await clear('download:1')
  expect(cancelDownload).toHaveBeenCalledWith('download:1')
  expect(clearDownload).toHaveBeenCalledWith('download:1')
})

it('forwards interrupted-task resume actions to the native manager', async () => {
  const { resumeDownload: resume } = await import('../../src/features/downloads/store')
  await resume('download:interrupted')
  expect(resumeDownload).toHaveBeenCalledWith('download:interrupted')
})
