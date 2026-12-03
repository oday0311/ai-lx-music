import { expect, it } from 'vitest'
import { summarize, safeError } from '../../src/features/source-benchmark/metrics'
const sample = (outcome: string, elapsedMs = 1000) => ({
  sampleId: 'kw:1',
  name: 'Sample',
  platform: 'kw',
  round: 1,
  outcome,
  elapsedMs,
  reason: '',
})
const row = (status: string, cases: ReturnType<typeof sample>[], expected = 4) => ({
  id: 'fish',
  name: 'Fish',
  status,
  cases,
  expected,
  requiredHosts: [],
})
it('scores four verified samples at one second as 97', () =>
  expect(
    summarize(
      row(
        'complete',
        Array.from({ length: 4 }, () => sample('verified')),
      ),
    ),
  ).toMatchObject({ score: 97, passed: 4, total: 4, medianMs: 1000 }))
it('counts unsupported samples and computes even medians from successes only', () =>
  expect(
    summarize(
      row('complete', [
        sample('verified', 1000),
        sample('verified', 3000),
        sample('unsupported', 0),
        sample('failed', 500),
      ]),
    ),
  ).toMatchObject({ score: 47, passed: 2, total: 4, medianMs: 2000 }))
it('scores a completed failed run as zero without an invented median', () =>
  expect(
    summarize(
      row(
        'complete',
        Array.from({ length: 4 }, () => sample('failed')),
      ),
    ),
  ).toMatchObject({ score: 0, medianMs: null }))
it.each(['cancelled', 'permission', 'initializing', 'init_failed', 'failed'])(
  'does not rank %s rows',
  (status) => expect(summarize(row(status, [sample('verified')])).score).toBeNull(),
)
it('does not rank incomplete cases even if row is accidentally marked complete', () =>
  expect(summarize(row('complete', [sample('verified')])).score).toBeNull())
it('redacts signed URLs and credentials in error details', () => {
  const text = safeError(new Error('request https://example.com/a?token=secret key=abc password=q'))
  expect(text).not.toContain('secret')
  expect(text).not.toContain('abc')
  expect(text).not.toContain('password=q')
})

it('redacts quoted JSON and common API credential labels in errors', () => {
  const message = safeError(
    new Error('{"api_key":"private", "access_token":"hidden", "secret":"sensitive"}'),
  )
  expect(message).not.toContain('private')
  expect(message).not.toContain('hidden')
  expect(message).not.toContain('sensitive')
})
