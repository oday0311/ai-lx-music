import { expect, it } from 'vitest'
import { normalizeSearch, providers } from '../../src/features/search/providers'

it('exposes all migrated providers in the search selector', () => {
  expect(providers.map((provider) => provider.id)).toEqual(['kw', 'kg', 'tx', 'wy', 'mg'])
})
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

it('normalizes QQ search results', () => {
  const page = normalizeSearch(
    'tx',
    {
      code: 0,
      data: {
        song: {
          totalnum: 1,
          list: [
            {
              mid: 'tx-mid',
              name: 'QQ Song',
              singer: [{ name: 'Singer' }],
              album: { name: 'Album' },
              interval: 125,
            },
          ],
        },
      },
    },
    2,
  )
  expect(page.tracks[0]).toMatchObject({
    sourceId: 'tx-mid',
    name: 'QQ Song',
    singer: 'Singer',
    album: 'Album',
    duration: 125,
  })
  expect(page.total).toBe(1)
})

it('normalizes NetEase search results', () => {
  const page = normalizeSearch(
    'wy',
    {
      code: 200,
      result: {
        songCount: 1,
        songs: [
          {
            id: 163,
            name: 'WY Song',
            ar: [{ name: 'Singer' }],
            al: { id: 9, name: 'Album' },
            dt: 126000,
          },
        ],
      },
    },
    1,
  )
  expect(page.tracks[0]).toMatchObject({
    sourceId: '163',
    name: 'WY Song',
    singer: 'Singer',
    album: 'Album',
    duration: 126,
  })
  expect(page.total).toBe(1)
})

it('normalizes Migu grouped search results', () => {
  const page = normalizeSearch(
    'mg',
    {
      code: '000000',
      songResultData: {
        totalCount: '1',
        resultList: [
          [
            {
              copyrightId: 'mg-copy',
              songId: 'mg-song',
              name: 'MG Song',
              singerList: [{ name: 'Singer' }],
              album: 'Album',
              duration: 127,
            },
          ],
        ],
      },
    },
    1,
  )
  expect(page.tracks[0]).toMatchObject({
    sourceId: 'mg-copy',
    name: 'MG Song',
    singer: 'Singer',
    album: 'Album',
    duration: 127,
  })
  expect(page.total).toBe(1)
})

it.each<['tx' | 'wy' | 'mg', unknown]>([
  ['tx', { code: 1 }],
  ['wy', { code: 500 }],
  ['mg', { code: '1' }],
])('rejects malformed %s response', (source, raw) => {
  expect(() => normalizeSearch(source, raw, 1)).toThrow()
})

it('passes distinct Migu source identifiers from search to the LX script', () => {
  const page = normalizeSearch(
    'mg',
    {
      code: '000000',
      songResultData: {
        totalCount: 1,
        resultList: [
          [{ songId: '1000006265', copyrightId: '6005751NC91', name: '歌', singerList: [] }],
        ],
      },
    },
    1,
  )
  expect(page.tracks[0].sourceData).toMatchObject({
    songmid: '1000006265',
    copyrightId: '6005751NC91',
  })
})

it('normalizes the legacy fields returned by the actual QQ search endpoint', () => {
  const page = normalizeSearch(
    'tx',
    {
      code: 0,
      data: {
        song: {
          totalnum: 1,
          list: [
            {
              songmid: '003LYCbo3NT9oj',
              songid: 3353105,
              songname: 'Piano',
              albumname: 'Yours Truly',
              albumid: 485167,
              interval: 234,
              singer: [{ name: 'Ariana Grande' }],
              size128: 3744000,
              strMediaMid: 'media-mid',
            },
          ],
        },
      },
    },
    1,
  )
  expect(page.tracks).toHaveLength(1)
  expect(page.tracks[0]).toMatchObject({
    sourceId: '003LYCbo3NT9oj',
    name: 'Piano',
    album: 'Yours Truly',
    singer: 'Ariana Grande',
    sourceData: {
      songmid: '003LYCbo3NT9oj',
      albumId: 485167,
      types: [{ type: '128k', hash: 'media-mid' }],
    },
  })
})

it('preserves Migu audio formats and real asize/isize fields for source requests', () => {
  const page = normalizeSearch(
    'mg',
    {
      code: '000000',
      songResultData: {
        totalCount: 1,
        resultList: [
          [
            {
              songId: '1145167522',
              copyrightId: '6005667KN03',
              name: 'Hong Kong',
              audioFormats: [
                { formatType: 'PQ', asize: '3473033', isize: '3473033' },
                { formatType: 'HQ', isize: '8682268' },
                { formatType: 'SQ', size: '35621335' },
                { formatType: 'ZQ24', androidSize: '76962086' },
                { formatType: 'VIDEO', asize: '100' },
              ],
            },
          ],
        ],
      },
    },
    1,
  )
  expect(page.tracks[0].sourceData?.types).toEqual([
    { type: '128k', size: '3473033' },
    { type: '320k', size: '8682268' },
    { type: 'flac', size: '35621335' },
    { type: 'flac24bit', size: '76962086' },
  ])
  expect(page.tracks[0].sourceData?._types).toEqual({
    '128k': { size: '3473033' },
    '320k': { size: '8682268' },
    flac: { size: '35621335' },
    flac24bit: { size: '76962086' },
  })
})
