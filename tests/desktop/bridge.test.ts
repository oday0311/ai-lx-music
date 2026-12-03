import { flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from 'vitest'
import { initDesktop, retryDesktopPublish, stopDesktop } from '../../src/features/desktop/store'
import type { DesktopPlayerState } from '../../src/features/desktop/types'
import { initPlayer, player, setOnlineResolver } from '../../src/features/player/store'
import type { Track } from '../../src/domain/music'

const edge = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }))
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: edge.invoke,
}))
vi.mock('@tauri-apps/api/webviewWindow', () => ({
  getCurrentWebviewWindow: () => ({ listen: edge.listen }),
}))

const track = {
  id: 'kw:1',
  source: 'kw',
  sourceId: '1',
  name: 'Song',
  singer: '',
  album: '',
  duration: 20,
} satisfies Track
const handlers = new Map<string, (event: { payload: unknown }) => void>()
const published: DesktopPlayerState[] = []
let statusListening: boolean
let pause: MockInstance<HTMLMediaElement['pause']>
let play: MockInstance<HTMLMediaElement['play']>

beforeEach(() => {
  edge.listen.mockImplementation(async (name, handler) => {
    if (handlers.has(name)) throw new Error('duplicate listener')
    handlers.set(name, handler)
    return () => {
      handlers.delete(name)
    }
  })
  edge.invoke.mockImplementation(async (name, args) => {
    if (name === 'desktop_get_status') {
      statusListening = handlers.has('desktop-status') && handlers.has('desktop-player-action')
      return {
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
    }
    if (name === 'desktop_publish_player') {
      published.push(args.state)
      return
    }
    throw new Error('Unexpected command ' + name)
  })
  statusListening = false
  published.length = 0
  pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  initPlayer()
  setOnlineResolver(async (track) => 'https://example.invalid/' + track.sourceId)
  Object.assign(player, {
    queue: [track, { ...track, id: 'kw:2', sourceId: '2' }],
    index: 0,
    playing: true,
    loading: false,
    progress: 1,
    lyric: '[00:01]First\n[00:03]Second',
  })
})
afterEach(async () => {
  stopDesktop()
  await flushPromises()
  vi.restoreAllMocks()
  edge.invoke.mockReset()
  edge.listen.mockReset()
})

function action(payload: unknown) {
  handlers.get('desktop-player-action')!({ payload })
}

it('routes directed actions to the playing Audio and the existing queue', async () => {
  await Promise.all([initDesktop(), initDesktop()])
  expect(statusListening).toBe(true)
  action('toggle')
  expect(pause).toHaveBeenCalledTimes(1)
  action('previous')
  expect(player.index).toBe(0)
  action('next')
  await flushPromises()
  expect(player.index).toBe(1)
  expect(play).toHaveBeenCalledTimes(1)
  action('previous')
  await flushPromises()
  expect(player.index).toBe(0)
  stopDesktop()
  expect(handlers.size).toBe(0)
})

it('ignores an unknown action, an absent selection, and toggles during loading', async () => {
  await initDesktop()
  action({ action: 'next' })
  expect(player.index).toBe(0)
  player.loading = true
  action('toggle')
  player.index = -1
  action('next')
  player.loading = false
  action('toggle')
  expect(player.index).toBe(-1)
  expect(pause).not.toHaveBeenCalled()
  expect(play).not.toHaveBeenCalled()
})

it('publishes changed lines, with at most one call in flight', async () => {
  await initDesktop()
  await flushPromises()
  expect(published.map((s) => s.currentLine)).toEqual(['First'])
  player.progress = 1.5
  await flushPromises()
  expect(published.map((s) => s.currentLine)).toEqual(['First'])

  let finish!: () => void
  edge.invoke.mockImplementationOnce((name, args) => {
    expect(name).toBe('desktop_publish_player')
    published.push(args.state)
    return new Promise<void>((resolve) => {
      finish = resolve
    })
  })
  player.progress = 3
  await nextTick()
  await flushPromises()
  expect(published.map((s) => s.currentLine)).toEqual(['First', 'Second'])
  player.progress = 0
  await flushPromises()
  expect(published.map((s) => s.currentLine)).toEqual(['First', 'Second'])
  finish()
  await flushPromises()
  expect(published.map((s) => s.currentLine)).toEqual(['First', 'Second', ''])
})

it('unregisters a pending listener when the main view has already unmounted', async () => {
  let register!: () => void
  edge.listen.mockImplementationOnce(
    (name, handler) =>
      new Promise((resolve) => {
        register = () => {
          handlers.set(name, handler)
          resolve(async () => {
            handlers.delete(name)
            throw new Error('webview closed')
          })
        }
      }),
  )
  const started = initDesktop()
  stopDesktop()
  register()
  await started
  expect(handlers.size).toBe(0)
  expect(edge.invoke).not.toHaveBeenCalled()
})

it('retries a transient failure even when paused on an unchanged lyric', async () => {
  await initDesktop()
  await flushPromises()
  vi.useFakeTimers()
  try {
    edge.invoke.mockRejectedValueOnce(new Error('temporarily unavailable'))
    player.playing = false
    await nextTick()
    await vi.advanceTimersByTimeAsync(5000)
    expect(published.at(-1)?.playing).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})

it('bounds automatic retries and allows manual recovery for the last projection', async () => {
  await initDesktop()
  await flushPromises()
  vi.useFakeTimers()
  try {
    edge.invoke.mockClear().mockRejectedValue(new Error('offline'))
    player.playing = false
    await nextTick()
    await vi.runAllTimersAsync()
    expect(edge.invoke.mock.calls.length).toBe(4)
    edge.invoke.mockResolvedValue(undefined)
    retryDesktopPublish()
    await Promise.resolve()
    expect(edge.invoke).toHaveBeenCalledTimes(5)
    expect(edge.invoke.mock.lastCall?.[1].state.playing).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})

it('supersedes a scheduled retry on change and cancels it on teardown', async () => {
  await initDesktop()
  await flushPromises()
  vi.useFakeTimers()
  try {
    edge.invoke.mockRejectedValueOnce(new Error('offline'))
    player.progress = 3
    await nextTick()
    await Promise.resolve()
    player.progress = 0
    await nextTick()
    await vi.runAllTimersAsync()
    expect(published.map((s) => s.currentLine)).toEqual(['First', ''])
    edge.invoke.mockRejectedValueOnce(new Error('offline'))
    player.progress = 1
    await nextTick()
    await Promise.resolve()
    const calls = edge.invoke.mock.calls.length
    stopDesktop()
    await vi.runAllTimersAsync()
    expect(edge.invoke).toHaveBeenCalledTimes(calls)
  } finally {
    vi.useRealTimers()
  }
})
