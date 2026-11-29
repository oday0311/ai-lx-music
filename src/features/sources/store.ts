import { invoke } from '@tauri-apps/api/core'
import { reactive } from 'vue'
import { sourceRuntime } from './runtime'
import { scriptInfo, type SourceManifest } from './protocol'
import { loadScript, saveScript, native, registerRemoteMedia } from '../../platform/desktop'
import { setOnlineResolver, invalidateSourcePlayback, setMetadataResolvers } from '../player/store'
import { metadataResolvers } from '../metadata/resolvers'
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
    const available = Object.values(manifest.sources).flatMap((source) => source?.qualitys ?? [])
    if (!available.includes(sources.quality)) sources.quality = available[0] ?? '128k'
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
    const url = await sourceRuntime.resolve(track, sources.quality)
    return await registerRemoteMedia(url)
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'FAKE_IP_HOST' && 'message' in e)
      sourceRuntime.onHostApproval(String(e.message))
    if (!sourceRuntime.manifest) sources.active = false
    const message = errorMessage(e)
    if (sources.pendingHosts.length)
      throw new Error(`${message}；音源还有域名等待授权，请前往设置确认并重新激活后重试。`)
    if (message.includes('没有可用候选') || message.includes('冷却中'))
      throw new Error(
        `音源接口暂不可用或处于冷却中，请稍后重试，或前往设置重新激活/更换音源。原始错误：${message}`,
      )
    throw e
  }
})

sourceRuntime.onStopped = () => {
  sources.active = false
  sources.manifest = null
}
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

setMetadataResolvers(
  metadataResolvers({
    runtime: sourceRuntime,
    active: () => sources.active,
    onHostApproval: (host) => sourceRuntime.onHostApproval(host),
  }),
)
