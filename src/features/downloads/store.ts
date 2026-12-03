import { reactive } from 'vue'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { isTauri } from '@tauri-apps/api/core'
import type { Track } from '../../domain/music'
import {
  cancelDownload as cancelNative,
  resumeDownload as resumeNative,
  clearDownload as clearNative,
  loadDownloads,
  startDownload,
  type DownloadTask,
} from '../../platform/desktop'

export const downloads = reactive<{ tasks: DownloadTask[]; error: string }>({
  tasks: [],
  error: '',
})
let stopListening: UnlistenFn | null = null
export async function initDownloads() {
  if (!isTauri()) return
  downloads.tasks = await loadDownloads()
  stopListening?.()
  stopListening = await listen<DownloadTask>('download-updated', (event) => {
    const index = downloads.tasks.findIndex((task) => task.id === event.payload.id)
    if (index < 0) downloads.tasks.push(event.payload)
    else downloads.tasks[index] = event.payload
  })
}
export async function downloadTrack(track: Track, url: string) {
  const id = `download:${track.source}:${track.sourceId}:${Date.now()}`
  try {
    await startDownload(id, track, url)
    downloads.error = ''
  } catch (error) {
    downloads.error = error instanceof Error ? error.message : String(error)
  }
}
export async function cancelDownload(id: string) {
  await cancelNative(id)
}
export async function clearDownload(id: string) {
  await clearNative(id)
  downloads.tasks = downloads.tasks.filter((task) => task.id !== id)
}
export async function resumeDownload(id: string) {
  await resumeNative(id)
}
