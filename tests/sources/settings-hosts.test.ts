import { mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
vi.mock('../../src/features/library/store', () => ({
  library: { data: { settings: { theme: 'light' } } },
  mutateLibrary: vi.fn(),
}))
vi.mock('../../src/features/player/store', () => ({ setLocalLyrics: vi.fn() }))
vi.mock('../../src/features/sources/store', async () => {
  const { reactive } = await import('vue')
  return {
    sources: reactive({
      pendingHosts: ['shared.example.com', 'play.example.com'],
      busy: false,
      script: '',
      active: false,
      error: '',
      manifest: null,
    }),
    sourceMetadata: () => ({}),
    approveHosts: vi.fn(),
    approveHost: vi.fn(),
    activateSource: vi.fn(),
    deactivateSource: vi.fn(),
    replaceSource: vi.fn(),
  }
})
vi.mock('../../src/features/source-benchmark/store', async () => {
  const { reactive } = await import('vue')
  return {
    benchmark: {
      state: reactive({
        report: { rows: [{ requiredHosts: ['shared.example.com', 'test.example.com'] }] },
        previous: { rows: [{ requiredHosts: ['old.example.com'] }] },
      }),
    },
  }
})
import SettingsView from '../../src/features/sources/SettingsView.vue'
import { approveHosts, sources } from '../../src/features/sources/store'
import { benchmark } from '../../src/features/source-benchmark/store'
import { sourceHostApprovals } from '../../src/features/sources/hostApprovals'
beforeEach(() => {
  sourceHostApprovals.hosts = ['old.example.com']
  sourceHostApprovals.busy = false
  vi.clearAllMocks()
})
it('shows the union of playback, current and previous report hosts, excluding session grants', async () => {
  const view = mount(SettingsView, { global: { stubs: { BenchmarkPanel: true, Icon: true } } })
  const button = view.get('[data-test="approve-all-hosts"]')
  expect(button.text()).toContain('（3）')
  await button.trigger('click')
  expect(approveHosts).toHaveBeenCalledWith([
    'shared.example.com',
    'play.example.com',
    'test.example.com',
  ])
  sourceHostApprovals.busy = true
  await view.vm.$nextTick()
  expect(button.attributes('disabled')).toBeDefined()
})
it('offers a disabled empty state without a native grant', async () => {
  sources.pendingHosts = []
  benchmark.state.report = null
  benchmark.state.previous = null
  const view = mount(SettingsView, { global: { stubs: { BenchmarkPanel: true, Icon: true } } })
  expect(view.get('[data-test="approve-all-hosts"]').attributes('disabled')).toBeDefined()
  expect(view.text()).toContain('暂无待授权域名')
  expect(approveHosts).not.toHaveBeenCalled()
})
