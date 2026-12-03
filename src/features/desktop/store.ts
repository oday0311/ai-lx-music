import { invoke, isTauri } from '@tauri-apps/api/core'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { computed, reactive, watch } from 'vue'
import { errorMessage } from '../../domain/music'
import { currentTrack, player, skip, togglePlay } from '../player/store'
import { parseDesktopLyrics, projectDesktopPlayer } from './projection'
import type { DesktopPlayerState, DesktopSettingsPatch, DesktopStatus } from './types'

export const desktop = reactive({
  status: null as DesktopStatus | null,
  busy: false,
  settingsError: '',
  connectionError: '',
  publishError: '',
})

interface Connection {
  cleanup: Array<() => void>
  statusEvents: number
  startup?: Promise<void>
}

let connection: Connection | undefined
let pendingState: DesktopPlayerState | undefined
let publishing = false
let attempts = 0
let retryTimer: ReturnType<typeof setTimeout> | undefined
const retryDelays = [250, 1000, 3000]

export function retryDesktopPublish() {
  if (!connection) return
  clearTimeout(retryTimer)
  attempts = 0
  pendingState = projection.value
  void publishPending()
}

const lines = computed(() => parseDesktopLyrics(player.lyric))
const projection = computed(() => projectDesktopPlayer(player, lines.value))

function handleAction(action: unknown) {
  if (!currentTrack()) return
  if (action === 'toggle' && !player.loading) void togglePlay()
  if (action === 'previous') skip(-1)
  if (action === 'next') skip(1)
}

async function publishPending() {
  if (publishing) return
  publishing = true
  while (connection && pendingState) {
    const active = connection
    const state = pendingState
    pendingState = undefined
    try {
      await invoke('desktop_publish_player', { state })
      if (connection === active) desktop.publishError = ''
    } catch (error) {
      if (connection !== active) continue
      desktop.publishError = '无法同步桌面播放状态。' + errorMessage(error)
      // A newer projection already queued while this request was in flight.
      if (pendingState) continue
      pendingState = state
      const delay = retryDelays[attempts++]
      if (delay !== undefined) retryTimer = setTimeout(publishPending, delay)
      break
    }
  }
  publishing = false
}

async function readStatus(active: Connection) {
  const statusEvents = active.statusEvents
  try {
    const status = await invoke<DesktopStatus>('desktop_get_status')
    if (connection === active && active.statusEvents === statusEvents) desktop.status = status
    if (connection === active) desktop.connectionError = ''
  } catch (error) {
    if (connection !== active || active.statusEvents !== statusEvents) return
    desktop.status = null
    desktop.connectionError = '无法读取桌面设置。' + errorMessage(error)
  }
}

async function start(active: Connection) {
  try {
    const window = getCurrentWebviewWindow()
    const unlistenStatus = await window.listen<DesktopStatus>('desktop-status', ({ payload }) => {
      if (connection !== active) return
      active.statusEvents++
      desktop.status = payload
      desktop.connectionError = ''
    })
    if (connection !== active) {
      await unlistenStatus()
      return
    }
    active.cleanup.push(unlistenStatus)

    const unlistenActions = await window.listen('desktop-player-action', ({ payload }) => {
      if (connection === active) handleAction(payload)
    })
    if (connection !== active) {
      await unlistenActions()
      return
    }
    active.cleanup.push(unlistenActions)
  } catch (error) {
    if (connection === active) {
      stopDesktop()
      desktop.connectionError = '无法连接桌面功能。' + errorMessage(error)
    }
    return
  }

  const status = readStatus(active)
  active.cleanup.push(
    watch(() => JSON.stringify(projection.value), retryDesktopPublish, { immediate: true }),
  )
  await status
}

export function initDesktop() {
  if (!isTauri()) return
  if (connection) return connection.startup
  const active: Connection = { cleanup: [], statusEvents: 0 }
  connection = active
  desktop.busy = true
  active.startup = start(active).finally(() => {
    active.startup = undefined
    if (connection === active) desktop.busy = false
  })
  return active.startup
}

export function stopDesktop() {
  const active = connection
  connection = undefined
  pendingState = undefined
  clearTimeout(retryTimer)
  for (const dispose of active?.cleanup ?? []) {
    // Tauri removes the listener locally before its native unlisten request.
    void Promise.resolve(dispose()).catch(() => {})
  }
  desktop.status = null
  desktop.busy = false
  desktop.settingsError = desktop.connectionError = desktop.publishError = ''
}

export async function refreshDesktopStatus() {
  const active = connection
  if (!active) return initDesktop()
  if (active.startup) return active.startup
  if (desktop.busy) return
  desktop.busy = true
  await readStatus(active)
  if (connection === active) desktop.busy = false
}

export async function updateDesktopSettings(patch: DesktopSettingsPatch) {
  const active = connection
  if (!active || !desktop.status || desktop.busy) return
  desktop.busy = true
  const statusEvents = active.statusEvents
  try {
    const status = await invoke<DesktopStatus>('desktop_update_settings', { patch })
    if (connection !== active) return
    if (active.statusEvents === statusEvents) desktop.status = status
    desktop.settingsError = ''
  } catch (error) {
    if (connection !== active) return
    desktop.settingsError = '无法保存桌面设置。' + errorMessage(error)
    await readStatus(active)
  } finally {
    if (connection === active) desktop.busy = false
  }
}
