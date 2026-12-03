import { errorMessage } from '../../domain/music'
export function summarize(row: {
  status: string
  expected: number
  cases: { outcome: string; elapsedMs: number }[]
}) {
  const successes = row.cases.filter(
    (c) => c.outcome === 'verified' && Number.isFinite(c.elapsedMs) && c.elapsedMs >= 0,
  )
  const times = successes.map((c) => c.elapsedMs).sort((a, b) => a - b)
  const medianMs = times.length
    ? (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2
    : null
  const complete =
    row.status === 'complete' && row.expected > 0 && row.cases.length === row.expected
  const score = complete
    ? Math.round(
        100 * (successes.length / row.expected) * (1 - 0.03 * Math.min((medianMs ?? 0) / 1000, 10)),
      )
    : null
  return { score, passed: successes.length, total: row.expected, medianMs }
}
export function safeError(error: unknown): string {
  return errorMessage(error)
    .replace(/https?:\/\/[^\s)]+/gi, '[地址已隐藏]')
    .replace(
      /\b((?:api[_-]?)?key|(?:access[_-]?)?token|sign|password|authorization|secret)["']?\s*[=:]\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s;,}]+)/gi,
      '$1=[已隐藏]',
    )
    .slice(0, 400)
}
