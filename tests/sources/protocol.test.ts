import { expect, it } from 'vitest'
import { validateManifest, validateAudioUrl } from '../../src/features/sources/protocol'
it('rejects invalid init', () =>
  expect(() =>
    validateManifest({
      sources: { kw: { type: 'music', actions: ['shell'], qualitys: ['128k'] } },
    }),
  ).toThrow())
it('accepts supported source contract', () =>
  expect(
    validateManifest({
      sources: { kw: { type: 'music', actions: ['musicUrl'], qualitys: ['128k'] } },
    }).sources.kw?.qualitys,
  ).toEqual(['128k']))
it('rejects executable or local URLs', () => {
  for (const url of [
    'javascript:alert(1)',
    'file:///a.mp3',
    'http://127.0.0.1/a',
    'https://user:pass@example.com',
  ])
    expect(() => validateAudioUrl(url)).toThrow()
})

it('rejects oversized and recursive source messages', async () => {
  const { assertSourceMessage } = await import('../../src/features/sources/protocol')
  expect(() =>
    assertSourceMessage({
      kind: 'http',
      id: '1',
      options: { body: 'a'.repeat(2 * 1024 * 1024 + 1) },
    }),
  ).toThrow()
  const cyclic: any = { kind: 'inited' }
  cyclic.data = cyclic
  expect(() => assertSourceMessage(cyclic)).toThrow()
})

it('rejects unsupported binary payloads even when they have no enumerable fields', async () => {
  const { assertSourceMessage } = await import('../../src/features/sources/protocol')
  expect(() =>
    assertSourceMessage({ kind: 'http', options: { body: new ArrayBuffer(8) } }),
  ).toThrow()
})
it('allows shared non-cyclic manifest arrays', async () => {
  const { assertSourceMessage } = await import('../../src/features/sources/protocol')
  const qualities = ['128k']
  expect(() =>
    assertSourceMessage({
      kind: 'inited',
      data: { sources: { kw: { qualitys: qualities }, kg: { qualitys: qualities } } },
    }),
  ).not.toThrow()
})
