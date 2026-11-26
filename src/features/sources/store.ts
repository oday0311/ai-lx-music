import { invoke } from '@tauri-apps/api/core'
import { reactive } from 'vue'
import { sourceRuntime } from './runtime'
import { scriptInfo, type SourceManifest } from './protocol'
import { loadScript, saveScript, native } from '../../platform/desktop'
import { setOnlineResolver, invalidateSourcePlayback } from '../player/store'
import { errorMessage, type Quality } from '../../domain/music'
export const sources = reactive({
  script: '',
  manifest: null as SourceManifest | null,
  active: false,
  busy: false,
  error: '',
  quality: '128k' as Quality,
  pendingHosts: [] as string[],
})
export const sourceMetadata = () => scriptInfo(sources.script)
export async function initSources() {
  if (!native) return
  try {
    sources.script = (await loadScript()) ?? ''
  } catch (e) {
    sources.error = errorMessage(e)
  }
}
export async function activateSource() {
  sources.busy = true
  sources.error = ''
  deactivateSource()
  try {
    const manifest = await sourceRuntime.load(sources.script)
    sources.manifest = manifest
    sources.active = true
  } catch (e) {
    sources.error = errorMessage(e)
  } finally {
    sources.busy = false
  }
}
export function deactivateSource() {
  invalidateSourcePlayback()
  sourceRuntime.dispose()
  sources.manifest = null
  sources.active = false
}
export async function replaceSource(script: string) {
  deactivateSource()
  await invoke('clear_source_hosts')
  sources.pendingHosts = []
  await saveScript(script)
  sources.script = script
  sources.error = ''
}
setOnlineResolver(async (track) => {
  if (!sources.active) throw new Error('请先在设置中激活兼容的自定义音源')
  try {
    return await sourceRuntime.resolve(track, sources.quality)
  } catch (e) {
    if (!sourceRuntime.manifest) sources.active = false
    throw e
  }
})

sourceRuntime.onHostApproval = (host) => {
  if (!sources.pendingHosts.includes(host)) sources.pendingHosts.push(host)
}
export async function approveHost(host: string) {
  try {
    await invoke('approve_source_host', { host })
    sources.pendingHosts = sources.pendingHosts.filter((h) => h !== host)
    await activateSource()
  } catch (e) {
    sources.error = errorMessage(e)
  }
}
