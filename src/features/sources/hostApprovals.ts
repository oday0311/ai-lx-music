import { invoke } from '@tauri-apps/api/core'
import { reactive } from 'vue'

export const sourceHostApprovals = reactive({ hosts: [] as string[], busy: false })

export async function grantSourceHosts(hosts: string[]): Promise<string[]> {
  if (sourceHostApprovals.busy) return []
  const snapshot = [...new Set(hosts)].filter((host) => !sourceHostApprovals.hosts.includes(host))
  if (!snapshot.length) return []
  sourceHostApprovals.busy = true
  try {
    await invoke('approve_source_hosts', { hosts: snapshot })
    sourceHostApprovals.hosts = [...sourceHostApprovals.hosts, ...snapshot]
    return snapshot
  } finally {
    sourceHostApprovals.busy = false
  }
}

export function resetSourceHostApprovals() {
  sourceHostApprovals.hosts = []
}
