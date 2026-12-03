import { describe, it, expect } from 'vitest'
import {
  normalizeItems,
  normalizeTracks,
  safeArtwork,
} from '../../src/features/discovery/providers'
describe('discovery normalization', () => {
  it('filters unsupported playlists but uses upstream page size', () => {
    const result = normalizeItems(
      'kw',
      'playlists',
      {
        code: 200,
        data: {
          data: Array.from({ length: 20 }, (_, i) => ({
            id: String(i + 1),
            name: 'A &amp; B',
            digest: i ? '9' : '8',
          })),
          total: 40,
        },
      },
      1,
    )
    expect(result.items).toHaveLength(1)
    expect(result.items[0].name).toBe('A & B')
    expect(result.hasMore).toBe(true)
  })
  it('preserves kugou identities, quality hashes and filename fallback', () => {
    const result = normalizeTracks(
      'kg',
      'playlist',
      {
        songs: {
          status: 1,
          data: {
            total: 1,
            info: [
              {
                hash: 'abc',
                audio_id: 12,
                album_audio_id: 34,
                filename: 'Singer - Song &amp; title',
                duration: Infinity,
                '320hash': 'hq',
              },
            ],
          },
        },
        info: { status: 1, data: { specialname: 'List' } },
      },
      1,
    )
    expect(result.name).toBe('List')
    expect(result.tracks[0]).toMatchObject({
      name: 'Song & title',
      singer: 'Singer',
      duration: 0,
      sourceData: {
        songmid: 12,
        albumAudioId: 34,
        hash: 'abc',
        _types: { '320k': { hash: 'hq' } },
      },
    })
  })
  it('uses song_duration and skips missing or duplicate ids', () => {
    const result = normalizeTracks(
      'kw',
      'board',
      {
        name: '榜',
        num: '3',
        musiclist: [
          { id: 1, name: 'Song', song_duration: '189', duration: '16' },
          { id: 1 },
          { name: 'bad' },
        ],
      },
      1,
    )
    expect(result.tracks).toHaveLength(1)
    expect(result.tracks[0].duration).toBe(189)
    expect(result.tracks[0].sourceData?.interval).toBe('3:09')
  })
  it('rejects failed and malformed replies', () => {
    expect(() => normalizeItems('kg', 'boards', { status: 0, data: { info: [] } }, 1)).toThrow()
    expect(() => normalizeItems('kw', 'playlists', '<html>', 1)).toThrow()
    expect(() => normalizeTracks('kg', 'board', { status: 1, data: {} }, 1)).toThrow()
  })
  it('restricts artwork to platform HTTPS hosts', () => {
    expect(safeArtwork('http://imge.kugou.com/{size}/a')).toBe('https://imge.kugou.com/240/a')
    expect(safeArtwork('http://c1.kgimg.com/{size}/a')).toBe('https://c1.kgimg.com/240/a')
    expect(safeArtwork('https://evil.test/a')).toBeUndefined()
  })
})

it('preserves advertised Kuwo quality sizes for compatible source scripts', () => {
  const result = normalizeTracks(
    'kw',
    'playlist',
    {
      result: 'ok',
      musiclist: [
        {
          id: 7,
          name: 'Song',
          N_MINFO:
            'level:exhigh,bitrate:320,format:mp3,size:9.2Mb;level:lossless,bitrate:2000,format:flac,size:30Mb',
        },
      ],
    },
    1,
  )
  expect(result.tracks[0].sourceData?._types).toEqual({
    '320k': { size: '9.2MB' },
    flac: { size: '30MB' },
  })
})

it('falls back to filename when Kugou title and authors are empty', () => {
  const result = normalizeTracks(
    'kg',
    'board',
    {
      status: 1,
      data: { info: [{ hash: 'abc', songname: '', authors: [], filename: '歌手 - 歌名' }] },
    },
    1,
  )
  expect(result.tracks[0]).toMatchObject({ name: '歌名', singer: '歌手' })
})
it('never renders board song arrays as metadata descriptions', () => {
  const result = normalizeTracks(
    'kg',
    'board',
    { status: 1, data: { info: [{ hash: 'abc', filename: '歌手 - 歌名' }] } },
    1,
  )
  expect(result.description).toBe('')
})
it('stops pagination at the native page limit', () => {
  expect(
    normalizeItems(
      'kg',
      'playlists',
      { status: 1, special_db: Array.from({ length: 20 }, (_, i) => ({ specialid: i + 1 })) },
      1000,
    ).hasMore,
  ).toBe(false)
  expect(
    normalizeTracks(
      'kg',
      'board',
      {
        status: 1,
        data: { info: Array.from({ length: 30 }, (_, i) => ({ hash: String(i + 1) })) },
      },
      1000,
    ).hasMore,
  ).toBe(false)
})

it('converts playlist description markup to safe plain text', () => {
  const result = normalizeTracks(
    'kw',
    'playlist',
    {
      result: 'ok',
      info: '第一段<br><br/>第二段 &amp; <b>说明</b><script>alert(1)</script>',
      musiclist: [],
    },
    1,
  )
  expect(result.description).toBe('第一段\n\n第二段 & 说明')
})

it('preserves escaped angle brackets as description text', () => {
  const result = normalizeTracks(
    'kw',
    'playlist',
    {
      result: 'ok',
      info: '精选 &lt;Live&gt; 录音',
      musiclist: [],
    },
    1,
  )
  expect(result.description).toBe('精选 <Live> 录音')
})

it('normalizes QQ playlist and board payloads', () => {
  const list = normalizeItems(
    'tx' as any,
    'playlists',
    {
      code: 0,
      data: {
        content: [
          {
            basic: {
              tid: 12,
              title: 'QQ 歌单',
              creator: { nick: '作者' },
              cover: { medium_url: 'https://y.gtimg.cn/a.jpg' },
            },
          },
        ],
        total_cnt: 1,
      },
    },
    1,
  )
  expect(list.items[0]).toMatchObject({ id: '12', name: 'QQ 歌单', author: '作者' })
  const songs = normalizeTracks(
    'tx' as any,
    'board',
    {
      code: 0,
      songlist: [
        {
          mid: 'tx-1',
          title: 'QQ Song',
          singer: [{ name: 'Singer' }],
          album: { name: 'Album' },
          interval: 120,
        },
      ],
      total_song_num: 1,
      topinfo: { ListName: 'QQ 榜' },
    },
    1,
  )
  expect(songs.tracks[0]).toMatchObject({ sourceId: 'tx-1', name: 'QQ Song', singer: 'Singer' })
})

it('normalizes NetEase playlist and board payloads', () => {
  const list = normalizeItems(
    'wy' as any,
    'playlists',
    {
      code: 200,
      playlists: [
        {
          id: 1,
          name: '网易歌单',
          creator: { nickname: '作者' },
          coverImgUrl: 'https://p1.music.126.net/a.jpg',
        },
      ],
      total: 1,
    },
    1,
  )
  expect(list.items[0]).toMatchObject({ id: '1', name: '网易歌单', author: '作者' })
  const songs = normalizeTracks(
    'wy' as any,
    'playlist',
    {
      code: 200,
      playlist: {
        name: '网易列表',
        description: '介绍',
        creator: { nickname: '作者' },
        coverImgUrl: 'https://p1.music.126.net/a.jpg',
        trackCount: 1,
        tracks: [
          { id: 2, name: 'WY Song', ar: [{ name: 'Singer' }], al: { name: 'Album' }, dt: 121000 },
        ],
      },
    },
    1,
  )
  expect(songs.tracks[0]).toMatchObject({ sourceId: '2', name: 'WY Song', duration: 121 })
})

it('normalizes Migu playlist and board payloads', () => {
  const list = normalizeItems(
    'mg' as any,
    'playlists',
    {
      code: '000000',
      data: {
        contents: [
          {
            resType: '2021',
            resId: '3',
            txt: '咪咕歌单',
            txt2: '介绍',
            img: 'https://d.musicapp.migu.cn/a.jpg',
          },
        ],
      },
    },
    1,
  )
  expect(list.items[0]).toMatchObject({ id: '3', name: '咪咕歌单' })
  const songs = normalizeTracks(
    'mg' as any,
    'board',
    {
      code: '000000',
      columnInfo: {
        columnTitle: '咪咕榜',
        contents: [
          {
            objectInfo: {
              id: 'mg-1',
              songId: 'mg-1',
              name: 'MG Song',
              singerList: [{ name: 'Singer' }],
              album: 'Album',
              duration: 122,
            },
          },
        ],
      },
    },
    1,
  )
  expect(songs.tracks[0]).toMatchObject({ sourceId: 'mg-1', name: 'MG Song', singer: 'Singer' })
})
