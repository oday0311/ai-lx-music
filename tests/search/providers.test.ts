import { expect, it } from 'vitest'
import { normalizeSearch } from '../../src/features/search/providers'
it('normalizes kw provider fields', () => {
  const page = normalizeSearch(
    'kw',
    {
      TOTAL: '1',
      abslist: [
        {
          MUSICRID: 'MUSIC_12',
          SONGNAME: 'Hello',
          ARTIST: 'A&amp;B',
          ALBUM: 'Album',
          DURATION: '120',
        },
      ],
    },
    1,
  )
  expect(page.tracks[0]).toMatchObject({
    sourceId: '12',
    name: 'Hello',
    singer: 'A&B',
    duration: 120,
  })
  expect(page.total).toBe(1)
})
it('rejects changed response shapes', () =>
  expect(() => normalizeSearch('kw', { error: 'limit' }, 1)).toThrow())
it('supports empty results', () =>
  expect(normalizeSearch('kg', { error_code: 0, data: { total: 0, lists: [] } }, 1).tracks).toEqual(
    [],
  ))
