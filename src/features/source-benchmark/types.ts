import type { Track, Quality } from '../../domain/music'
import type { SourceManifest } from '../sources/protocol'
export type RowStatus =
  | 'queued'
  | 'downloading'
  | 'initializing'
  | 'testing'
  | 'complete'
  | 'init_failed'
  | 'permission'
  | 'failed'
  | 'cancelled'
export interface ProbeResult {
  passed: boolean
  reason: string
  sampleBytes: number
  totalBytes: number | null
  contentType: string
  status: number
}
export interface CaseResult {
  sampleId: string
  name: string
  platform: string
  round: number
  outcome: 'verified' | 'failed' | 'unsupported'
  elapsedMs: number
  reason: string
  probe?: ProbeResult
}
export interface BenchmarkRow {
  id: string
  name: string
  version: string
  hash: string
  status: RowStatus
  expected: number
  cases: CaseResult[]
  requiredHosts: string[]
  reason: string
}
export interface BenchmarkReport {
  version: 1
  runId: string
  startedAt: string
  finishedAt: string | null
  status: 'running' | 'completed' | 'cancelled'
  quality: '128k'
  rounds: number
  samples: Track[]
  rows: BenchmarkRow[]
}
export interface TestRuntime {
  onHostApproval: (host: string) => void
  load: (script: string) => Promise<SourceManifest>
  resolve: (track: Track, quality: Quality) => Promise<string>
  dispose: () => void
}
export interface BenchmarkDependencies {
  samples: Track[]
  download: (id: string, signal: AbortSignal) => Promise<{ script: string; url: string }>
  runtime: () => TestRuntime
  probe: (url: string, duration: number, signal: AbortSignal) => Promise<ProbeResult>
  hash: (script: string) => Promise<string>
  now: () => number
}
