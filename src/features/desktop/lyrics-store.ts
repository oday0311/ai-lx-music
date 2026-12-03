import { invoke } from '@tauri-apps/api/core'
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
    ['trackId', 'title', 'singer', 'currentLine', 'nextLine'].every(
      (key) => typeof state[key] === 'string',
    ) &&
    ['playing', 'loading', 'canPrevious', 'canNext'].every(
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
  let unlisten: (() => void) | undefined

  function receive(value: unknown) {
    if (!active || !isSnapshot(value) || value.revision <= (snapshot.value?.revision ?? -1)) return
    snapshot.value = value
    readError.value = ''
  }

  async function retryRead() {
    if (!active || loading.value) return
    loading.value = true
    try {
      if (!unlisten) {
        const dispose = await getCurrentWebviewWindow().listen(
          'desktop-lyrics-state',
          ({ payload }) => receive(payload),
        )
        if (!active) {
          await dispose()
          return
        }
        unlisten = dispose
      }
      const initial = await invoke('desktop_get_lyrics')
      if (!isSnapshot(initial)) throw new Error('无法读取桌面歌词')
      receive(initial)
    } catch {
      if (active && !snapshot.value) readError.value = '无法读取桌面歌词'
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
    // Tauri removes the listener locally before its native unlisten request.
    void Promise.resolve(unlisten?.()).catch(() => {})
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
    if (!state?.trackId || state.loading) return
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
