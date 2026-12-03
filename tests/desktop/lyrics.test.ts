import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import DesktopLyrics from '../../src/features/desktop/DesktopLyrics.vue'
import type { DesktopLyricsSnapshot } from '../../src/features/desktop/types'

const edge = vi.hoisted(() => ({ invoke: vi.fn(), startDragging: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({
  invoke: edge.invoke,
  Channel: class {
    id = 37
    constructor(handler: (snapshot: unknown) => void) {
      receive = handler
    }
  },
}))
vi.mock('@tauri-apps/api/webviewWindow', () => ({
  getCurrentWebviewWindow: () => ({ startDragging: edge.startDragging }),
}))

const baseState: DesktopLyricsSnapshot['state'] = {
  hasTrack: true,
  title: 'Song',
  singer: 'Singer',
  playing: false,
  loading: false,
  canPrevious: false,
  canNext: false,
  currentLine: 'First',
  nextLine: 'Second',
  lyricStatus: 'ready',
}
let receive: (snapshot: unknown) => void
beforeEach(() => {
  edge.invoke.mockReset()
  edge.invoke.mockResolvedValue({ revision: 0, state: baseState })
  edge.startDragging.mockReset()
  edge.startDragging.mockResolvedValue(undefined)
})

it('keeps the newest valid event when the initial request resolves later', async () => {
  let finish!: (snapshot: DesktopLyricsSnapshot) => void
  edge.invoke.mockImplementationOnce((name) => {
    expect(name).toBe('desktop_subscribe_lyrics')
    return new Promise((resolve) => {
      finish = resolve
    })
  })
  const wrapper = mount(DesktopLyrics)
  await flushPromises()
  receive({ revision: 4, state: { ...baseState, currentLine: 'New' } })
  receive({ revision: 5, state: { ...baseState, playing: 'false', currentLine: 'Malformed' } })
  receive({ revision: 4, state: { ...baseState, currentLine: 'Duplicate' } })
  finish({ revision: 3, state: { ...baseState, currentLine: 'Old' } })
  await flushPromises()
  expect(wrapper.text()).toContain('New')
  expect(wrapper.text()).not.toMatch(/Old|Malformed|Duplicate/)
  edge.invoke.mockRejectedValueOnce(new Error('webview closed'))
  wrapper.unmount()
  expect(edge.invoke).toHaveBeenCalledWith('desktop_unsubscribe_lyrics', { channelId: 37 })
  await flushPromises()
})

it('accepts revision zero and renders song and lyric strings as text', async () => {
  edge.invoke.mockResolvedValue({ revision: 0, state: { ...baseState, title: '<em>Song</em>' } })
  const wrapper = mount(DesktopLyrics)
  await flushPromises()
  expect(wrapper.text()).toContain('<em>Song</em>')
  expect(wrapper.text()).toContain('Singer')
  expect(wrapper.text()).toContain('First')
  expect(wrapper.text()).toContain('Second')
  expect(wrapper.find('em').exists()).toBe(false)
})

it.each([
  [{ hasTrack: false, lyricStatus: 'idle' }, '未播放歌曲', true],
  [{ loading: true, lyricStatus: 'loading' }, '正在加载歌词', true],
  [{ lyricStatus: 'empty' }, '暂无歌词', false],
  [{ lyricStatus: 'error' }, '歌词加载失败', false],
])('shows the appropriate message for %j', async (state, message, disabled) => {
  edge.invoke.mockResolvedValue({ revision: 0, state: { ...baseState, currentLine: '', ...state } })
  const wrapper = mount(DesktopLyrics)
  await flushPromises()
  expect(wrapper.text()).toContain(message)
  expect(wrapper.get('button[aria-label="播放"]').attributes('disabled') !== undefined).toBe(
    disabled,
  )
})

it('uses a dedicated drag region and sends playback and hide requests to native code', async () => {
  const wrapper = mount(DesktopLyrics)
  await flushPromises()
  await wrapper.get('button[aria-label="播放"]').trigger('mousedown', { button: 0 })
  expect(edge.startDragging).not.toHaveBeenCalled()
  await wrapper.get('.lyrics-drag').trigger('mousedown', { button: 0 })
  expect(edge.startDragging).toHaveBeenCalledOnce()
  await wrapper.get('button[aria-label="播放"]').trigger('click')
  await wrapper.get('button[aria-label="关闭桌面歌词"]').trigger('click')
  expect(edge.invoke.mock.calls.slice(1)).toEqual([
    ['desktop_player_action', { action: 'toggle' }],
    ['desktop_hide_lyrics'],
  ])
})

it('shows an action error and clears it after a successful retry', async () => {
  const wrapper = mount(DesktopLyrics)
  await flushPromises()
  edge.invoke.mockRejectedValueOnce({ code: 'desktop', message: '当前不能执行此播放操作' })
  const toggle = wrapper.get('button[aria-label="播放"]')
  await toggle.trigger('click')
  await flushPromises()
  expect(wrapper.get('[role="alert"]').text()).toContain('当前不能执行此播放操作')
  await toggle.trigger('click')
  await flushPromises()
  expect(wrapper.find('[role="alert"]').exists()).toBe(false)
})

it('reconnects the same mounted lyrics window after a transient subscription failure', async () => {
  edge.invoke.mockRejectedValueOnce(new Error('temporarily unavailable'))
  const wrapper = mount(DesktopLyrics)
  await flushPromises()
  expect(wrapper.text()).toContain('无法读取桌面歌词')

  const retry = wrapper.findAll('button').find((button) => button.text() === '重试')
  expect(retry?.exists()).toBe(true)
  await retry?.trigger('click')
  await flushPromises()
  expect(
    edge.invoke.mock.calls.filter(([name]) => name === 'desktop_subscribe_lyrics'),
  ).toHaveLength(2)
  expect(wrapper.text()).toContain('First')
  receive({ revision: 1, state: { ...baseState, currentLine: 'Reconnected' } })
  await flushPromises()
  expect(wrapper.text()).toContain('Reconnected')
  expect(wrapper.text()).not.toContain('无法读取桌面歌词')
  wrapper.unmount()
  expect(edge.invoke).toHaveBeenCalledWith('desktop_unsubscribe_lyrics', { channelId: 37 })
})

it('releases a subscription when registration resolves after unmount', async () => {
  let finish!: (value: DesktopLyricsSnapshot) => void
  edge.invoke.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const wrapper = mount(DesktopLyrics)
  wrapper.unmount()
  finish({ revision: 0, state: baseState })
  await flushPromises()
  expect(edge.invoke).toHaveBeenCalledWith('desktop_unsubscribe_lyrics', { channelId: 37 })
})
