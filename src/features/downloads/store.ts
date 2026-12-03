import { reactive } from 'vue'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { isTauri } from '@tauri-apps/api/core'
import { errorMessage, type Track } from '../../domain/music'
import { sourceRuntime } from '../sources/runtime'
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
let stopHostListening: UnlistenFn | null = null
export async function initDownloads() {
  if (!isTauri()) return
  downloads.tasks = await loadDownloads()
  stopListening?.()
  stopHostListening?.()
  stopHostListening = await listen<string>('download-host-approval', (event) =>
    sourceRuntime.onHostApproval(event.payload),
  )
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
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === 'FAKE_IP_HOST' &&
      'message' in error &&
      typeof error.message === 'string'
    ) {
      sourceRuntime.onHostApproval(error.message)
      downloads.error = `请到设置授权 ${error.message} 后重试下载`
    } else downloads.error = errorMessage(error)
    throw new Error(downloads.error)
  }
}
async function taskAction(action: () => Promise<void>) {
  try {
    await action()
    downloads.error = ''
  } catch (error) {
    downloads.error = errorMessage(error)
  }
}
export async function cancelDownload(id: string) {
  await taskAction(() => cancelNative(id))
}
export async function clearDownload(id: string) {
  await taskAction(async () => {
    await clearNative(id)
    downloads.tasks = downloads.tasks.filter((task) => task.id !== id)
  })
}
export async function resumeDownload(id: string) {
  await taskAction(() => resumeNative(id))
}
