import { reactive } from 'vue'
import { sourceCatalog } from '../sources/catalog'
import { scriptInfo } from '../sources/protocol'
import { safeError } from './metrics'
import type { BenchmarkDependencies, BenchmarkReport, TestRuntime } from './types'
export function abortable<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const cancel = () => reject(new DOMException('测试已取消', 'AbortError'))
    if (signal.aborted) {
      operation.catch(() => {})
      cancel()
      return
    }
    signal.addEventListener('abort', cancel, { once: true })
    operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel))
  })
}
export function createBenchmarkController(deps: BenchmarkDependencies) {
  const state = reactive({
    running: false,
    report: null as BenchmarkReport | null,
    previous: null as BenchmarkReport | null,
    currentSource: '',
    phase: '',
    completed: 0,
    total: 0,
  })
  let generation = 0
  let abort: AbortController | null = null
  function cancel() {
    if (!state.running) return
    abort?.abort()
    state.running = false
    if (state.report) {
      state.report.status = 'cancelled'
      state.report.finishedAt = new Date().toISOString()
      for (const row of state.report.rows)
        if (!['complete', 'init_failed', 'permission', 'failed'].includes(row.status)) {
          row.status = 'cancelled'
          row.reason = '用户取消'
        }
    }
    state.phase = '已取消'
  }
  async function start(ids: string[], rounds: number) {
    const selected = Array.from(new Set(ids))
    if (state.running) throw new Error('已有测试正在运行')
    if (
      !selected.length ||
      selected.some((id) => !(sourceCatalog as readonly string[]).includes(id)) ||
      !Number.isInteger(rounds) ||
      rounds < 1 ||
      rounds > 3
    )
      throw new Error('请选择音源及 1–3 轮测试')
    if (!deps.samples.length) throw new Error('没有测试样本')
    const version = ++generation
    abort = new AbortController()
    const signal = abort.signal
    const expected = deps.samples.length * rounds
    state.previous = state.report
    const report: BenchmarkReport = {
      version: 1,
      runId: crypto.randomUUID(),
      startedAt: new Date().toISOString(),
      finishedAt: null,
      status: 'running',
      quality: '128k',
      rounds,
      samples: JSON.parse(JSON.stringify(deps.samples)),
      rows: selected.map((id) => ({
        id,
        name: id,
        version: '',
        hash: '',
        status: 'queued',
        expected,
        cases: [],
        requiredHosts: [],
        reason: '',
      })),
    }
    state.report = report
    state.running = true
    state.completed = 0
    state.total = selected.length * (expected + 1)
    const active = () => version === generation && !signal.aborted
    for (let index = 0; index < report.rows.length && active(); index++) {
      // Use the reactive row so the view receives incremental results.
      const row = state.report!.rows[index]
      const base = index * (expected + 1)
      let runtime: TestRuntime | undefined
      let initialized = false
      const dispose = () => runtime?.dispose()
      try {
        state.currentSource = row.id
        state.phase = '下载最新脚本'
        row.status = 'downloading'
        const download = await abortable(deps.download(row.id, signal), signal)
        if (!active()) break
        const info = scriptInfo(download.script)
        row.name = info.name || row.id
        row.version = info.version || ''
        row.hash = await abortable(deps.hash(download.script), signal)
        if (!active()) break
        row.status = 'initializing'
        state.phase = '初始化隔离沙箱'
        runtime = deps.runtime()
        signal.addEventListener('abort', dispose, { once: true })
        runtime.onHostApproval = (host) => {
          if (active() && !row.requiredHosts.includes(host)) {
            row.requiredHosts.push(host)
            runtime?.dispose()
          }
        }
        const manifest = await abortable(runtime.load(download.script), signal)
        if (!active()) break
        initialized = true
        state.completed = base + 1
        row.status = 'testing'
        for (let round = 1; round <= rounds && active() && row.status === 'testing'; round++)
          for (const sample of deps.samples) {
            if (!active()) break
            state.phase = `第 ${round}/${rounds} 轮 · ${sample.name} · ${sample.source === 'kw' ? '酷我' : '酷狗'}`
            const started = deps.now()
            const capability = manifest.sources[sample.source]
            const result = {
              sampleId: sample.id,
              name: sample.name,
              platform: sample.source,
              round,
              outcome: 'failed' as 'verified' | 'failed' | 'unsupported',
              elapsedMs: 0,
              reason: '',
              probe: undefined as Awaited<ReturnType<BenchmarkDependencies['probe']>> | undefined,
            }
            try {
              if (
                !capability?.actions.includes('musicUrl') ||
                !capability.qualitys.includes('128k')
              ) {
                result.outcome = 'unsupported'
                result.reason = '未声明支持该平台的 128k'
              } else {
                const url = await abortable(runtime.resolve(sample, '128k'), signal)
                const probe = await abortable(deps.probe(url, sample.duration, signal), signal)
                result.probe = probe
                result.outcome = probe.passed ? 'verified' : 'failed'
                result.reason = safeError(probe.reason)
                result.probe = { ...probe, reason: result.reason }
              }
            } catch (error) {
              if (!active()) break
              if (
                error &&
                typeof error === 'object' &&
                'code' in error &&
                error.code === 'FAKE_IP_HOST' &&
                'message' in error
              ) {
                const host = String(error.message)
                if (!row.requiredHosts.includes(host)) row.requiredHosts.push(host)
              }
              result.reason = safeError(error)
            }
            if (!active()) break
            result.elapsedMs = Math.max(0, deps.now() - started)
            row.cases.push(result)
            state.completed = base + 1 + row.cases.length
            if (row.requiredHosts.length) {
              row.status = 'permission'
              row.reason = '需要网络域名授权，未评分'
              break
            }
            if ('manifest' in runtime && !runtime.manifest) {
              row.reason = '沙箱已停止，剩余样本未完成'
              row.status = 'failed'
              break
            }
          }
        if (active() && row.status === 'testing')
          row.status = row.cases.length === expected ? 'complete' : 'failed'
      } catch (error) {
        if (active()) {
          row.status = row.requiredHosts.length
            ? 'permission'
            : initialized
              ? 'failed'
              : row.status === 'initializing'
                ? 'init_failed'
                : 'failed'
          row.reason = safeError(error)
        }
      } finally {
        signal.removeEventListener('abort', dispose)
        if (runtime) runtime.onHostApproval = () => {}
        dispose()
        if (active()) state.completed = base + expected + 1
      }
    }
    if (version === generation) {
      if (active()) {
        state.report!.status = 'completed'
        state.phase = '测试完成'
      }
      state.report!.finishedAt = new Date().toISOString()
      state.running = false
      state.currentSource = ''
    }
  }
  return { state, start, cancel }
}
