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
const handlers = new Map<string, (event: { payload: string }) => void>()
const requestedHosts: string[] = []
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (name: string, handler: (event: { payload: string }) => void) => {
    handlers.set(name, handler)
    return () => handlers.delete(name)
  }),
}))
vi.mock('../../src/features/sources/runtime', () => ({
  sourceRuntime: { onHostApproval: (host: string) => requestedHosts.push(host) },
}))

const track: Track = {
  id: 'kw:1',
  source: 'kw',
  sourceId: '1',
  name: 'Song',
  singer: 'Singer',
  album: '',
  duration: 0,
}
afterEach(() => {
  vi.clearAllMocks()
  requestedHosts.length = 0
})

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

it('surfaces native download host requests through the existing explicit approval flow', async () => {
  const { initDownloads } = await import('../../src/features/downloads/store')
  await initDownloads()
  const handler = handlers.get('download-host-approval')
  expect(handler).toBeDefined()
  handler!({ payload: 'car-er.kuwo.cn' })
  expect(requestedHosts).toEqual(['car-er.kuwo.cn'])
})

it('routes a first-download preflight host rejection into explicit approval and an actionable error', async () => {
  const { downloadTrack, downloads } = await import('../../src/features/downloads/store')
  startDownload.mockRejectedValueOnce({ code: 'FAKE_IP_HOST', message: 'car-bj.kuwo.cn' })
  await expect(downloadTrack(track, 'https://car-bj.kuwo.cn/song')).rejects.toThrow(
    '请到设置授权 car-bj.kuwo.cn 后重试下载',
  )
  expect(requestedHosts).toEqual(['car-bj.kuwo.cn'])
  expect(downloads.error).toBe('请到设置授权 car-bj.kuwo.cn 后重试下载')
})
