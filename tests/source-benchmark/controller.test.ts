import { expect, it, vi } from 'vitest'
import { createBenchmarkController } from '../../src/features/source-benchmark/controller'
const samples = [
  { id: 'kw:1', source: 'kw', sourceId: '1', name: 'One', singer: 'A', album: '', duration: 200 },
  { id: 'kg:2', source: 'kg', sourceId: '2', name: 'Two', singer: 'B', album: '', duration: 200 },
] as any
function setup(overrides: Record<string, unknown> = {}) {
  let clock = 0
  const runtimes: any[] = []
  const deps = {
    samples,
    now: () => {
      clock += 500
      return clock
    },
    hash: async () => 'a'.repeat(64),
    download: async () => ({ script: 'fixture', url: 'https://example.com/script.js' }),
    runtime: () => {
      const r = {
        onHostApproval: (_host: string) => {},
        load: async () => ({
          id: 'custom',
          name: 'Fixture',
          sources: {
            kw: { actions: ['musicUrl'], qualitys: ['128k'] },
            kg: { actions: ['musicUrl'], qualitys: ['128k'] },
          },
        }),
        resolve: async () => 'https://example.com/audio',
        dispose: vi.fn(),
      }
      runtimes.push(r)
      return r
    },
    probe: async () => ({
      passed: true,
      reason: '',
      sampleBytes: 65536,
      totalBytes: 4000000,
      contentType: 'audio/mpeg',
      status: 206,
    }),
    ...overrides,
  }
  return { controller: createBenchmarkController(deps as any), deps, runtimes }
}
it('runs isolated sources sequentially and records complete results', async () => {
  const { controller, runtimes } = setup()
  await controller.start(['fish', 'huanyin'], 2)
  expect(controller.state.running).toBe(false)
  expect(controller.state.report?.status).toBe('completed')
  expect(controller.state.report?.rows.map((r: any) => r.cases.length)).toEqual([4, 4])
  expect(controller.state.completed).toBe(controller.state.total)
  expect(runtimes).toHaveLength(2)
  expect(runtimes.every((r) => r.dispose.mock.calls.length > 0)).toBe(true)
})
it('continues after one source download fails and leaves it unscored', async () => {
  const { controller } = setup({
    download: async (id: string) => {
      if (id === 'fish') throw new Error('offline')
      return { script: 'fixture', url: '' }
    },
  })
  await controller.start(['fish', 'huanyin'], 1)
  expect(controller.state.report?.rows[0].status).toBe('failed')
  expect(controller.state.report?.rows[1].status).toBe('complete')
})
it('cancels an outstanding download and ignores its late result', async () => {
  let release!: (value: any) => void
  const { controller } = setup({ download: () => new Promise((r) => (release = r)) })
  const run = controller.start(['fish'], 1)
  controller.cancel()
  await run
  expect(controller.state.running).toBe(false)
  expect(controller.state.report?.status).toBe('cancelled')
  const before = JSON.stringify(controller.state.report)
  release({ script: 'late', url: '' })
  await Promise.resolve()
  expect(JSON.stringify(controller.state.report)).toBe(before)
})
it('separates permission failures from ordinary source failures', async () => {
  let runtime: any
  const { controller } = setup({
    runtime: () =>
      (runtime = {
        onHostApproval: () => {},
        load: async () => {
          runtime.onHostApproval('audio.example.com')
          throw new Error('blocked')
        },
        resolve: async () => '',
        dispose: () => {},
      }),
  })
  await controller.start(['fish'], 1)
  const row = controller.state.report!.rows[0]
  expect(row.status).toBe('permission')
  expect(row.requiredHosts).toEqual(['audio.example.com'])
})
it('records unsupported samples without sending a request', async () => {
  const resolve = vi.fn(async () => '')
  const { controller } = setup({
    runtime: () => ({
      onHostApproval: () => {},
      load: async () => ({ sources: {} }),
      resolve,
      dispose: () => {},
    }),
  })
  await controller.start(['fish'], 1)
  expect(controller.state.report!.rows[0].cases.map((x: any) => x.outcome)).toEqual([
    'unsupported',
    'unsupported',
  ])
  expect(resolve).not.toHaveBeenCalled()
})
it('rejects an empty selection before changing a completed report', async () => {
  const { controller } = setup()
  await controller.start(['fish'], 1)
  const report = controller.state.report
  await expect(controller.start([], 1)).rejects.toThrow()
  expect(controller.state.report).toBe(report)
})
it('stops all remaining rounds when audio probe needs domain approval', async () => {
  const resolve = vi.fn(async () => 'https://example.com/audio')
  const { controller } = setup({
    runtime: () => ({
      onHostApproval: () => {},
      load: async () => ({
        sources: {
          kw: { actions: ['musicUrl'], qualitys: ['128k'] },
          kg: { actions: ['musicUrl'], qualitys: ['128k'] },
        },
      }),
      resolve,
      dispose: () => {},
    }),
    probe: async () => {
      throw { code: 'FAKE_IP_HOST', message: 'audio.example.com' }
    },
  })
  await controller.start(['fish'], 3)
  expect(controller.state.report!.rows[0].status).toBe('permission')
  expect(resolve).toHaveBeenCalledOnce()
})
it('keeps a replacement run intact after cancelling a pending run', async () => {
  let release!: (value: any) => void
  let calls = 0
  const { controller } = setup({
    download: () =>
      ++calls === 1
        ? new Promise((r) => (release = r))
        : Promise.resolve({ script: 'fixture', url: '' }),
  })
  const oldRun = controller.start(['fish'], 1)
  controller.cancel()
  const newRun = controller.start(['huanyin'], 1)
  await Promise.all([oldRun, newRun])
  const before = JSON.stringify(controller.state.report)
  release({ script: 'late', url: '' })
  await Promise.resolve()
  expect(JSON.stringify(controller.state.report)).toBe(before)
  expect(controller.state.report!.rows[0].id).toBe('huanyin')
  expect(controller.state.report!.status).toBe('completed')
  expect(controller.state.previous!.status).toBe('cancelled')
})
