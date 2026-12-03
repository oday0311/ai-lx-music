import { Channel, invoke } from '@tauri-apps/api/core'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { onMounted, onUnmounted, shallowRef, ref } from 'vue'
import type { DesktopLyricsSnapshot } from './types'

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isSnapshot(value: unknown): value is DesktopLyricsSnapshot {
  if (
    !isObject(value) ||
    typeof value.revision !== 'number' ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 0 ||
    !isObject(value.state)
  )
    return false
  const state = value.state
  return (
    ['title', 'singer', 'currentLine', 'nextLine'].every((key) => typeof state[key] === 'string') &&
    ['hasTrack', 'playing', 'loading', 'canPrevious', 'canNext'].every(
      (key) => typeof state[key] === 'boolean',
    ) &&
    ['idle', 'loading', 'ready', 'empty', 'error'].some((status) => status === state.lyricStatus)
  )
}

function actionMessage(error: unknown, fallback: string) {
  return isObject(error) && typeof error.message === 'string' ? error.message : fallback
}

export function useDesktopLyrics() {
  const snapshot = shallowRef<DesktopLyricsSnapshot>()
  const loading = ref(false)
  const readError = ref('')
  const actionError = ref('')
  let active = false
  let subscription: Channel<unknown> | undefined

  function unsubscribe(channel: Channel<unknown>) {
    void invoke('desktop_unsubscribe_lyrics', { channelId: channel.id }).catch(() => {})
  }

  function receive(value: unknown) {
    if (!active || !isSnapshot(value) || value.revision <= (snapshot.value?.revision ?? -1)) return
    snapshot.value = value
    readError.value = ''
  }

  async function retryRead() {
    if (!active || loading.value) return
    loading.value = true
    const channel = new Channel<unknown>(receive)
    try {
      const initial = await invoke('desktop_subscribe_lyrics', { channel })
      if (!active) {
        unsubscribe(channel)
        return
      }
      if (!isSnapshot(initial)) throw new Error('无法读取桌面歌词')
      subscription = channel
      receive(initial)
    } catch {
      unsubscribe(channel)
      if (active) readError.value = '无法读取桌面歌词'
    } finally {
      if (active) loading.value = false
    }
  }

  onMounted(() => {
    active = true
    void retryRead()
  })

  onUnmounted(() => {
    active = false
    if (subscription) unsubscribe(subscription)
  })

  async function request(operation: () => Promise<void>, fallback: string) {
    actionError.value = ''
    try {
      await operation()
    } catch (error) {
      actionError.value = actionMessage(error, fallback)
    }
  }

  function toggle() {
    const state = snapshot.value?.state
    if (!state?.hasTrack || state.loading) return
    return request(() => invoke('desktop_player_action', { action: 'toggle' }), '无法控制播放')
  }

  function hide() {
    return request(() => invoke('desktop_hide_lyrics'), '无法关闭桌面歌词')
  }

  function drag(event: MouseEvent) {
    if (event.button !== 0) return
    return request(() => getCurrentWebviewWindow().startDragging(), '无法移动桌面歌词')
  }

  return { snapshot, loading, readError, actionError, retryRead, toggle, hide, drag }
}
