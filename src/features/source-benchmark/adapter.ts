import { invoke } from '@tauri-apps/api/core'
import { SourceRuntime } from '../sources/runtime'
import { benchmarkSamples } from './samples'
import type { BenchmarkDependencies, ProbeResult } from './types'
async function request<T>(
  command: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
): Promise<T> {
  if (signal.aborted) throw new DOMException('测试已取消', 'AbortError')
  const requestId = `benchmark-${crypto.randomUUID()}`
  const cancel = () => {
    void invoke('cancel_request', { requestId }).catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    return await invoke<T>(command, { ...args, requestId })
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}
export const benchmarkDependencies: BenchmarkDependencies = {
  samples: benchmarkSamples,
  download: (name, signal) => request('benchmark_download', { name }, signal),
  runtime: () => new SourceRuntime(),
  probe: (url, duration, signal) =>
    request<ProbeResult>('benchmark_probe', { url, duration }, signal),
  hash: async (script) =>
    Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script))),
      (b) => b.toString(16).padStart(2, '0'),
    ).join(''),
  now: () => performance.now(),
}
