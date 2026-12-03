import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import DesktopLyrics from '../../src/features/desktop/DesktopLyrics.vue'
import type { DesktopLyricsSnapshot, DesktopPlayerState } from '../../src/features/desktop/types'

const edge = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn(), startDragging: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: edge.invoke }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({
  getCurrentWebviewWindow: () => ({ listen: edge.listen, startDragging: edge.startDragging }),
}))

const baseState: DesktopPlayerState = {
  trackId: 'kw:1',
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
let unlisten: ReturnType<typeof vi.fn>
beforeEach(() => {
  unlisten = vi.fn()
  edge.listen.mockReset()
  edge.listen.mockImplementation(async (name, handler) => {
    expect(name).toBe('desktop-lyrics-state')
    receive = (payload) => handler({ payload })
    return unlisten
  })
  edge.invoke.mockReset()
  edge.invoke.mockResolvedValue({ revision: 0, state: baseState })
  edge.startDragging.mockReset()
  edge.startDragging.mockResolvedValue(undefined)
})

it('keeps the newest valid event when the initial request resolves later', async () => {
  let finish!: (snapshot: DesktopLyricsSnapshot) => void
  edge.invoke.mockImplementationOnce((name) => {
    expect(name).toBe('desktop_get_lyrics')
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
  unlisten.mockRejectedValueOnce(new Error('webview closed'))
  wrapper.unmount()
  expect(unlisten).toHaveBeenCalledOnce()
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
  [{ trackId: '', lyricStatus: 'idle' }, '未播放歌曲', true],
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

it('reconnects the same mounted lyrics window after a transient listener failure', async () => {
  edge.listen.mockRejectedValueOnce(new Error('temporarily unavailable'))
  const wrapper = mount(DesktopLyrics)
  await flushPromises()
  expect(wrapper.text()).toContain('无法读取桌面歌词')
  expect(edge.invoke).not.toHaveBeenCalled()

  const retry = wrapper.findAll('button').find((button) => button.text() === '重试')
  expect(retry?.exists()).toBe(true)
  await retry?.trigger('click')
  await flushPromises()
  expect(edge.invoke.mock.calls).toEqual([['desktop_get_lyrics']])
  expect(wrapper.text()).toContain('First')
  receive({ revision: 1, state: { ...baseState, currentLine: 'Reconnected' } })
  await flushPromises()
  expect(wrapper.text()).toContain('Reconnected')
  expect(wrapper.text()).not.toContain('无法读取桌面歌词')
  wrapper.unmount()
  expect(unlisten).toHaveBeenCalledOnce()
})

it('retries a failed lyrics read through the registered listener', async () => {
  edge.invoke.mockRejectedValueOnce(new Error('temporary read failure'))
  const wrapper = mount(DesktopLyrics)
  await flushPromises()

  const retry = wrapper.findAll('button').find((button) => button.text() === '重试')
  expect(retry?.exists()).toBe(true)
  await retry?.trigger('click')
  await flushPromises()
  expect(edge.invoke.mock.calls).toEqual([['desktop_get_lyrics'], ['desktop_get_lyrics']])
  expect(edge.listen).toHaveBeenCalledOnce()
  expect(wrapper.text()).toContain('First')
  wrapper.unmount()
})
