import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import DesktopSettingsPanel from '../../src/features/desktop/DesktopSettingsPanel.vue'
import { initDesktop, refreshDesktopStatus, stopDesktop } from '../../src/features/desktop/store'
import type { DesktopStatus } from '../../src/features/desktop/types'

const edge = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }))
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  invoke: edge.invoke,
}))
vi.mock('@tauri-apps/api/webviewWindow', () => ({
  getCurrentWebviewWindow: () => ({ listen: edge.listen }),
}))

const initial: DesktopStatus = {
  settings: {
    closeToTray: false,
    globalShortcuts: false,
    lyricsVisible: false,
    lyricsPosition: null,
  },
  trayAvailable: true,
  shortcutsActive: false,
  error: null,
}
let receiveStatus: (status: DesktopStatus) => void
beforeEach(() => {
  edge.invoke.mockReset()
  edge.listen.mockImplementation(async (name, handler) => {
    if (name === 'desktop-status') receiveStatus = (payload) => handler({ payload })
    return () => {}
  })
  vi.stubGlobal('isTauri', {})
})
afterEach(() => {
  stopDesktop()
  vi.unstubAllGlobals()
})

it('disables desktop controls in browser preview without invoking native commands', async () => {
  vi.unstubAllGlobals()
  await initDesktop()
  const view = mount(DesktopSettingsPanel)
  expect(view.findAll('input').map((input) => input.element.disabled)).toEqual([true, true, true])
  expect(view.text()).toContain('桌面客户端')
  expect(edge.invoke).not.toHaveBeenCalled()
})

it('waits for status, disables tray when unavailable, and reflects directed updates', async () => {
  let resolve!: (value: DesktopStatus) => void
  edge.invoke.mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r
      }),
  )
  const view = mount(DesktopSettingsPanel)
  const started = initDesktop()
  await flushPromises()
  const [tray, shortcuts, lyrics] = view.findAll('input')
  expect([tray, shortcuts, lyrics].map((input) => input.element.disabled)).toEqual([
    true,
    true,
    true,
  ])
  resolve({ ...initial, trayAvailable: false })
  await started
  await flushPromises()
  expect([tray, shortcuts, lyrics].map((input) => input.element.disabled)).toEqual([
    true,
    false,
    false,
  ])
  expect(view.text()).toContain('系统托盘不可用')
  receiveStatus({
    ...initial,
    shortcutsActive: true,
    settings: { ...initial.settings, globalShortcuts: true },
  })
  await flushPromises()
  expect(shortcuts.element.checked).toBe(true)
  expect(view.text()).toContain('全局快捷键已启用')
})

it('re-reads after an update failure and preserves the error until a successful retry', async () => {
  edge.invoke.mockImplementation(async (name) => {
    if (name === 'desktop_get_status') return initial
    if (name === 'desktop_publish_player') return
    throw new Error('Unexpected command ' + name)
  })
  const view = mount(DesktopSettingsPanel)
  await initDesktop()
  const shortcuts = view.findAll('input')[1]
  edge.invoke.mockRejectedValueOnce({ code: 'desktop', message: '快捷键已被占用' })
  await shortcuts.setValue(true)
  await flushPromises()
  expect(shortcuts.element.checked).toBe(false)
  expect(view.get('[role="alert"]').text()).toContain('快捷键已被占用')
  expect(edge.invoke.mock.calls.slice(-2)).toEqual([
    ['desktop_update_settings', { patch: { globalShortcuts: true } }],
    ['desktop_get_status'],
  ])
  edge.invoke.mockResolvedValueOnce({
    ...initial,
    settings: { ...initial.settings, globalShortcuts: true },
    shortcutsActive: true,
  })
  await shortcuts.setValue(true)
  await flushPromises()
  expect(shortcuts.element.checked).toBe(true)
  expect(view.find('[role="alert"]').exists()).toBe(false)
})

it('coalesces repeated startup retries until both native listeners are registered', async () => {
  edge.listen.mockClear()
  edge.listen.mockRejectedValueOnce(new Error('temporary listener failure'))
  edge.invoke.mockImplementation(async (name) => {
    if (name === 'desktop_get_status') return initial
    if (name === 'desktop_publish_player') return
    throw new Error('Unexpected command ' + name)
  })
  await initDesktop()
  const view = mount(DesktopSettingsPanel)
  const retry = view.get('button')
  expect(view.get('[role="alert"]').text()).toContain('temporary listener failure')

  let finishActions!: () => void
  edge.listen.mockImplementationOnce(async (_name, handler) => {
    receiveStatus = (payload) => handler({ payload })
    return () => {}
  })
  edge.listen.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishActions = () => resolve(() => {})
      }),
  )
  await retry.trigger('click')
  const repeated = refreshDesktopStatus()
  await flushPromises()
  expect(edge.invoke).not.toHaveBeenCalled()
  expect(retry.element.disabled).toBe(true)

  receiveStatus(initial)
  await flushPromises()
  expect(view.findAll('input').every((input) => input.element.disabled)).toBe(true)

  finishActions()
  await repeated
  await flushPromises()
  expect(edge.listen.mock.calls.map(([event]) => event)).toEqual([
    'desktop-status',
    'desktop-status',
    'desktop-player-action',
  ])
  expect(edge.invoke.mock.calls.map(([command]) => command)).toEqual([
    'desktop_get_status',
    'desktop_publish_player',
  ])
  expect(view.findAll('input').every((input) => !input.element.disabled)).toBe(true)
  view.unmount()
})
