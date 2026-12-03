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

it.each([
  ['cancel', 'cancelDownload', cancelDownload],
  ['resume', 'resumeDownload', resumeDownload],
  ['clear', 'clearDownload', clearDownload],
] as const)(
  'shows a native %s failure and lets a successful retry clear the error',
  async (_, name, nativeAction) => {
    const store = await import('../../src/features/downloads/store')
    const task = {
      id: 'download:retry',
      track,
      url: 'https://example.com/song.mp3',
      destination: '/tmp/song.mp3',
      tempPath: null,
      status: 'interrupted' as const,
      downloaded: 120,
      total: 300,
      error: null,
    }
    store.downloads.tasks = [task]
    store.downloads.error = ''
    nativeAction.mockRejectedValueOnce({ code: 'DOWNLOAD', message: '磁盘写入失败' })
    await expect(store[name](task.id)).resolves.toBeUndefined()
    expect(store.downloads.error).toContain('磁盘写入失败')
    expect(store.downloads.tasks).toEqual([task])
    await store[name](task.id)
    expect(store.downloads.error).toBe('')
    expect(store.downloads.tasks).toHaveLength(name === 'clearDownload' ? 0 : 1)
  },
)
