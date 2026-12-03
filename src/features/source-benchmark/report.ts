import { sourceCatalog } from '../sources/catalog'
import { benchmarkSamples } from './samples'
import { safeError, summarize } from './metrics'
import type { BenchmarkReport, RowStatus } from './types'
const statuses: RowStatus[] = ['complete', 'init_failed', 'permission', 'failed', 'cancelled']
const invalid = (): never => {
  throw new Error('测试报告格式无效，请重新测试')
}
const text = (v: unknown, max = 400) =>
  typeof v === 'string' ? safeError(v).slice(0, max) : invalid()
const integer = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : invalid()
export function cleanReport(input: unknown): BenchmarkReport {
  const v = input as BenchmarkReport
  if (
    !v ||
    v.version !== 1 ||
    !['completed', 'cancelled'].includes(v.status) ||
    v.quality !== '128k' ||
    !Array.isArray(v.rows) ||
    v.rows.length > 19
  )
    return invalid()
  const rounds = integer(v.rounds, 1, 3),
    expected = rounds * benchmarkSamples.length
  const seen = new Set<string>()
  const rows = v.rows.map((row) => {
    if (
      !(sourceCatalog as readonly string[]).includes(row.id) ||
      seen.has(row.id) ||
      !statuses.includes(row.status) ||
      row.expected !== expected ||
      !Array.isArray(row.cases) ||
      row.cases.length > expected ||
      !Array.isArray(row.requiredHosts)
    )
      return invalid()
    seen.add(row.id)
    const caseKeys = new Set<string>()
    const cases = row.cases.map((c) => {
      const sample = benchmarkSamples.find((s) => s.id === c.sampleId)
      if (
        !sample ||
        sample.source !== c.platform ||
        !['verified', 'failed', 'unsupported'].includes(c.outcome) ||
        !Number.isFinite(c.elapsedMs) ||
        c.elapsedMs < 0
      )
        return invalid()
      const round = integer(c.round, 1, rounds),
        key = `${c.sampleId}:${round}`
      if (caseKeys.has(key)) return invalid()
      caseKeys.add(key)
      const probe = c.probe
        ? {
            passed: !!c.probe.passed,
            reason: text(c.probe.reason),
            sampleBytes: integer(c.probe.sampleBytes, 0, 65536),
            totalBytes:
              c.probe.totalBytes === null
                ? null
                : integer(c.probe.totalBytes, 0, Number.MAX_SAFE_INTEGER),
            contentType: text(c.probe.contentType, 120),
            status: integer(c.probe.status, 100, 599),
          }
        : undefined
      return {
        sampleId: sample.id,
        name: sample.name,
        platform: sample.source,
        round,
        outcome: c.outcome,
        elapsedMs: c.elapsedMs,
        reason: text(c.reason),
        ...(probe ? { probe } : {}),
      }
    })
    if (row.status === 'complete' && cases.length !== expected) return invalid()
    const requiredHosts = row.requiredHosts.map((h) => {
      if (typeof h !== 'string' || h.length > 253 || !/^([a-z0-9-]+\.)+[a-z0-9-]+$/i.test(h))
        return invalid()
      return h
    })
    return {
      id: row.id,
      name: text(row.name, 120),
      version: text(row.version, 80),
      hash: /^[a-f0-9]{64}$/.test(row.hash) ? row.hash : '',
      status: row.status,
      expected,
      cases,
      requiredHosts,
      reason: text(row.reason),
    }
  })
  const startedAt = text(v.startedAt, 40),
    finishedAt = text(v.finishedAt, 40)
  if (!Number.isFinite(Date.parse(startedAt)) || !Number.isFinite(Date.parse(finishedAt)))
    return invalid()
  return {
    version: 1,
    runId: text(v.runId, 100),
    startedAt,
    finishedAt,
    status: v.status,
    quality: '128k',
    rounds,
    samples: JSON.parse(JSON.stringify(benchmarkSamples)),
    rows,
  }
}
const cell = (v: unknown) =>
  String(v)
    .replaceAll('|', '\\|')
    .replace(/[\r\n<>]/g, ' ')
export function markdownReport(input: BenchmarkReport): string {
  const report = cleanReport(input)
  const lines = [
    '# 音源测试报告',
    `测试时间：${report.startedAt} · ${report.rounds} 轮 · 128k · ${report.status}`,
    '',
    '评分 = 100 × 音频验证成功率 × (1 − 0.03 × min(成功耗时中位数秒, 10))。仅完整测试的音源评分。',
    '每条链接最多读取 64 KiB，检查 HTTP 状态、音频文件头和长度；不保证完整播放、歌曲匹配或音质。无完整长度时无法排除试听。',
    '',
    '| 音源 | 状态 | 通过 | 中位耗时 | 评分 |',
    '| --- | --- | --- | --- | --- |',
  ]
  for (const row of [...report.rows].sort(
    (a, b) => (summarize(b).score ?? -1) - (summarize(a).score ?? -1),
  )) {
    const s = summarize(row)
    lines.push(
      `| ${cell(row.name)} | ${row.status} | ${s.passed}/${s.total} | ${s.medianMs === null ? '—' : (s.medianMs / 1000).toFixed(2) + 's'} | ${s.score ?? '—'} |`,
    )
  }
  for (const row of report.rows) {
    lines.push(
      '',
      `## ${cell(row.name)} (${row.id})`,
      `版本：${cell(row.version)} · SHA-256：${row.hash}`,
      cell(row.reason),
      row.requiredHosts.length ? `待授权域名：${row.requiredHosts.join(', ')}` : '',
    )
    for (const c of row.cases)
      lines.push(
        `- 第 ${c.round} 轮 · ${c.platform} · ${cell(c.name)} · ${c.outcome} · ${(c.elapsedMs / 1000).toFixed(2)}s · ${cell(c.reason)}`,
      )
  }
  return lines.join('\n')
}
