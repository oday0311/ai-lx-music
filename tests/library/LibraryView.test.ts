import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }))
vi.mock('../../src/platform/desktop', () => ({
  native: false,
  importLocalTracks: vi.fn(),
  importBackup: vi.fn(),
  exportBackup: vi.fn(),
}))
import TrackTable from '../../src/components/TrackTable.vue'
import LibraryView from '../../src/features/library/LibraryView.vue'
import { library } from '../../src/features/library/store'
it('canceling playlist deletion preserves the playlist', async () => {
  const view = mount(LibraryView)
  const before = library.data.playlists.length
  await view.get('button[aria-label="删除歌单"]').trigger('click')
  expect(view.find('.modal').exists()).toBe(true)
  const cancel = view.findAll('.modal button').find((b) => b.text() === '取消')!
  await cancel.trigger('click')
  expect(view.find('.modal').exists()).toBe(false)
  expect(library.data.playlists.length).toBe(before)
  view.unmount()
})
it('empty library offers local import', () => {
  const view = mount(LibraryView)
  expect(view.text()).toContain('导入本地音乐')
  view.unmount()
})
it('playing a row emits the selected track', async () => {
  const track = {
    id: 'local:1',
    source: 'local' as const,
    sourceId: '1',
    name: 'Song',
    singer: 'Singer',
    album: 'Album',
    duration: 10,
  }
  const table = mount(TrackTable, { props: { tracks: [track] } })
  await table.get('.track-name').trigger('click')
  expect(table.emitted('play')?.[0]).toEqual([track])
})
