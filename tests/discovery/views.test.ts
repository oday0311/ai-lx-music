import { beforeEach, describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { invoke } from '@tauri-apps/api/core'
import PlaylistsView from '../../src/features/discovery/PlaylistsView.vue'
import PlaylistDetailView from '../../src/features/discovery/PlaylistDetailView.vue'
import LeaderboardView from '../../src/features/discovery/LeaderboardView.vue'
import { playTracks } from '../../src/features/player/store'
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  isTauri: () => false,
  convertFileSrc: (p: string) => p,
}))
vi.mock('../../src/features/player/store', () => ({
  playTracks: vi.fn(),
  currentTrack: () => null,
  formatTime: (n: number) => String(n),
  setOnlineResolver: vi.fn(),
  setMetadataResolvers: vi.fn(),
  invalidateSourcePlayback: vi.fn(),
}))
const kwList = {
  code: 200,
  data: {
    data: Array.from({ length: 20 }, (_, i) => ({
      id: String(i + 1),
      name: 'Test list',
      digest: '8',
    })),
    total: 40,
  },
}
const song = {
  result: 'ok',
  title: 'Real title',
  total: 1,
  musiclist: [{ id: 1, name: 'Playable song', artist: 'Singer', duration: 100 }],
}
async function open(path: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/songList/list', component: PlaylistsView },
      { path: '/songList/detail', component: PlaylistDetailView },
      { path: '/leaderboard', component: LeaderboardView },
    ],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
  await flushPromises()
  return { wrapper, router }
}
beforeEach(() => {
  vi.clearAllMocks()
})
describe('real discovery pages', () => {
  it('loads, paginates, changes platform and links with return context', async () => {
    vi.mocked(invoke).mockResolvedValue(kwList)
    const { wrapper, router } = await open('/songList/list?source=kw&sort=hot&page=2')
    expect(wrapper.text()).toContain('Test list')
    expect(wrapper.find('a').attributes('href')).toContain('listPage=2')
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '上一页')!
      .trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.page).toBe('1')
    expect(invoke).toHaveBeenCalledWith(
      'discovery_request',
      expect.objectContaining({ page: 1, sort: 'hot' }),
    )
    vi.mocked(invoke).mockResolvedValue({ status: 1, special_db: [] })
    await wrapper.find('select').setValue('kg')
    await flushPromises()
    expect(router.currentRoute.value.query.source).toBe('kg')
    expect(wrapper.text()).not.toContain('Test list')
    wrapper.unmount()
  })
  it('shows a retry after errors and plays only the loaded page; save errors are visible', async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(song)
    const { wrapper } = await open('/songList/detail?source=kw&id=3&page=1')
    expect(wrapper.get('[role="alert"]').text()).toContain('offline')
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Real title')
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '播放本页')!
      .trigger('click')
    expect(playTracks).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ name: 'Playable song' })]),
      0,
    )
    await wrapper.get('button[title="加入歌单"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="status"]').text()).toContain('请在桌面应用中操作')
    wrapper.unmount()
  })
  it('loads a real catalog and selects a board', async () => {
    vi.mocked(invoke).mockImplementation(async (cmd, args: any) =>
      cmd === 'cancel_request'
        ? undefined
        : args.operation === 'boards'
          ? { child: [{ source: '1', sourceid: '93', name: 'Top board' }] }
          : song,
    )
    const { wrapper, router } = await open('/leaderboard?source=kw')
    await wrapper.get('nav button').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.id).toBe('93')
    expect(wrapper.text()).toContain('Playable song')
    wrapper.unmount()
  })
  it('rejects malformed routes without issuing network calls', async () => {
    const { wrapper } = await open('/songList/detail?source=bad&id=1&page=-1')
    expect(wrapper.get('[role="alert"]').text()).toContain('不支持')
    expect(invoke).not.toHaveBeenCalled()
    wrapper.unmount()
  })
  it('hides old songs immediately and ignores late results when switching sources', async () => {
    let complete!: (value: unknown) => void
    vi.mocked(invoke).mockImplementation(async (cmd, args: any) => {
      if (cmd === 'cancel_request') return
      if (args.source === 'kw') return new Promise((r) => (complete = r))
      return {
        songs: { status: 1, data: { info: [], total: 0 } },
        info: { status: 1, data: { specialname: 'New platform' } },
      }
    })
    const { wrapper, router } = await open('/songList/detail?source=kw&id=1')
    await router.push('/songList/detail?source=kg&id=2')
    await flushPromises()
    complete(song)
    await flushPromises()
    expect(wrapper.text()).toContain('New platform')
    expect(wrapper.text()).not.toContain('Playable song')
    expect(invoke).toHaveBeenCalledWith('cancel_request', expect.anything())
    wrapper.unmount()
  })
})

it('displays kugou catalog names and clears board id on platform change', async () => {
  vi.mocked(invoke).mockImplementation(async (cmd, args: any) =>
    cmd === 'cancel_request'
      ? undefined
      : args.source === 'kg'
        ? args.operation === 'boards'
          ? { status: 1, data: { info: [{ isvol: 1, rankid: 88, rankname: '酷狗飙升榜' }] } }
          : { status: 1, data: { total: 0, info: [] } }
        : { child: [] },
  )
  const { wrapper, router } = await open('/leaderboard?source=kg&id=88')
  expect(wrapper.get('h2').text()).toBe('酷狗飙升榜')
  await wrapper.get('select').setValue('kw')
  await flushPromises()
  expect(router.currentRoute.value.query.id).toBeUndefined()
  expect(wrapper.find('h2').exists()).toBe(false)
  wrapper.unmount()
})
