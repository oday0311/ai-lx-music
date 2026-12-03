import { mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
const mock = vi.hoisted(() => ({
  run: vi.fn(),
  cancel: vi.fn(),
  restore: vi.fn(),
  export: vi.fn(),
}))
vi.mock('../../src/features/source-benchmark/store', async () => {
  const { reactive, ref } = await import('vue')
  return {
    benchmark: {
      state: reactive({
        running: false,
        report: null,
        previous: null,
        currentSource: '',
        phase: '',
        completed: 0,
        total: 0,
      }),
      cancel: mock.cancel,
    },
    runBenchmark: mock.run,
    restoreBenchmark: mock.restore,
    exportBenchmark: mock.export,
    benchmarkError: ref(''),
    savedReport: ref(false),
  }
})
vi.mock('../../src/platform/desktop', () => ({ native: true }))
import BenchmarkPanel from '../../src/features/source-benchmark/BenchmarkPanel.vue'
import { benchmark } from '../../src/features/source-benchmark/store'
const state = benchmark.state
beforeEach(() => {
  state.running = false
  state.report = null
  vi.clearAllMocks()
})
it('starts a selected run and offers cancellation while running', async () => {
  const view = mount(BenchmarkPanel)
  await view.get('[data-test="start"]').trigger('click')
  expect(mock.run).toHaveBeenCalledWith(expect.arrayContaining(['fish', 'xinghai']), 1)
  state.running = true
  await view.vm.$nextTick()
  await view.get('[data-test="cancel"]').trigger('click')
  expect(mock.cancel).toHaveBeenCalledOnce()
})
it('shows permission failure unscored and exposes its reason', async () => {
  state.report = {
    version: 1,
    runId: 'fixture',
    finishedAt: '2026-11-29T00:01:00Z',
    quality: '128k',
    rounds: 1,
    samples: [],
    status: 'completed',
    startedAt: '2026-11-29',
    rows: [
      {
        id: 'fish',
        name: 'Fish',
        status: 'permission',
        expected: 4,
        cases: [],
        requiredHosts: ['audio.example.com'],
        reason: '等待授权',
        hash: 'a'.repeat(64),
        version: '1',
      },
    ],
  }
  const view = mount(BenchmarkPanel)
  expect(view.get('[data-test="score"]').text()).toBe('—')
  expect(view.text()).toContain('等待授权')
  expect(view.text()).toContain('audio.example.com')
})
