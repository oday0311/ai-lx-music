import { ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { native } from '../../platform/desktop'
import { createBenchmarkController } from './controller'
import { benchmarkDependencies } from './adapter'
import { cleanReport, markdownReport } from './report'
import { safeError } from './metrics'
import type { BenchmarkReport } from './types'
export const benchmark = createBenchmarkController(benchmarkDependencies)
export const benchmarkError = ref('')
export const savedReport = ref(false)
let restoring: Promise<void> | undefined
let saveQueue = Promise.resolve()
export function restoreBenchmark() {
  if (!native) return Promise.resolve()
  return (restoring ??= invoke<unknown>('benchmark_load_report')
    .then((value) => {
      if (value && !benchmark.state.report) {
        benchmark.state.report = cleanReport(value)
        savedReport.value = true
      }
    })
    .catch((error) => {
      benchmarkError.value = safeError(error)
    }))
}
export async function runBenchmark(ids: string[], rounds: number) {
  if (!native) {
    benchmarkError.value = '请在桌面 App 中运行音源测试'
    return
  }
  benchmarkError.value = ''
  savedReport.value = false
  try {
    const run = benchmark.start(ids, rounds)
    const current = benchmark.state.report
    await run
    const report = cleanReport(current)
    saveQueue = saveQueue.catch(() => {}).then(() => invoke('benchmark_save_report', { report }))
    await saveQueue
  } catch (error) {
    benchmarkError.value = safeError(error)
  }
}
export async function exportBenchmark(report: BenchmarkReport, format: 'json' | 'md') {
  try {
    const clean = cleanReport(report)
    await invoke('benchmark_export', {
      format,
      content: format === 'json' ? JSON.stringify(clean, null, 2) : markdownReport(clean),
    })
  } catch (error) {
    benchmarkError.value = safeError(error)
  }
}
