import { expect, it } from 'vitest'
import { cleanReport, markdownReport } from '../../src/features/source-benchmark/report'
import { benchmarkSamples } from '../../src/features/source-benchmark/samples'
const fixture = () => ({
  version: 1,
  runId: 'test',
  startedAt: '2026-11-29T00:00:00Z',
  finishedAt: '2026-11-29T00:01:00Z',
  status: 'completed',
  quality: '128k',
  rounds: 1,
  samples: benchmarkSamples,
  rows: [
    {
      id: 'fish',
      name: 'Fish',
      version: '1',
      hash: 'a'.repeat(64),
      status: 'complete',
      expected: 4,
      requiredHosts: [],
      reason: '',
      cases: benchmarkSamples.map((sample) => ({
        sampleId: sample.id,
        name: sample.name,
        platform: sample.source,
        round: 1,
        outcome: 'verified',
        elapsedMs: 1000,
        reason: '音频文件头有效',
      })),
    },
  ],
})
it('restores a validated report and exports the same score with scope', () => {
  const report = cleanReport(fixture())
  expect(report.rows[0].cases).toHaveLength(4)
  expect(markdownReport(report)).toContain('97')
  expect(markdownReport(report)).toContain('64 KiB')
})
it('rejects malformed or interrupted reports instead of presenting a fresh score', () => {
  expect(() => cleanReport({ ...fixture(), version: 99 })).toThrow()
  expect(() => cleanReport({ ...fixture(), status: 'running' })).toThrow()
  const value = fixture()
  value.rows[0].cases[0].elapsedMs = NaN
  expect(() => cleanReport(value)).toThrow()
})
it('projects only report fields and removes credentials and URLs', () => {
  const value: any = fixture()
  value.script = 'secret script'
  value.rows[0].reason = 'token=secret https://signed.example/audio?key=private'
  value.rows[0].url = 'https://signed.example'
  const serialized = JSON.stringify(cleanReport(value))
  expect(serialized).not.toContain('secret')
  expect(serialized).not.toContain('signed.example')
  expect(serialized).not.toContain('private')
})
