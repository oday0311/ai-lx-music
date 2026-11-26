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
