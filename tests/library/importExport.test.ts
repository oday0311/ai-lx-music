import { expect, it } from 'vitest'
import { parseLibraryJson } from '../../src/features/library/importExport'
import { defaultLibrary } from '../../src/domain/music'
it('round trips valid data', () =>
  expect(parseLibraryJson(JSON.stringify(defaultLibrary()))).toEqual(defaultLibrary()))
it('rejects versions', () => expect(() => parseLibraryJson('{"version":99}')).toThrow())
it('rejects incomplete tracks', () => {
  const data = defaultLibrary()
  data.playlists[0].tracks.push({} as never)
  expect(() => parseLibraryJson(JSON.stringify(data))).toThrow()
})
it('rejects duplicate playlist ids', () => {
  const data = defaultLibrary()
  data.playlists.push(data.playlists[0])
  expect(() => parseLibraryJson(JSON.stringify(data))).toThrow()
})
it('rejects invalid volume', () => {
  const data = defaultLibrary()
  data.settings.volume = 2
  expect(() => parseLibraryJson(JSON.stringify(data))).toThrow()
})
