import { expect, it } from 'vitest'
import { parseLrc, lyricAt } from '../../src/features/lyrics/parse'
it('expands repeated tags', () =>
  expect(parseLrc('[00:01.20][00:02.30]Hello').map((x) => x.time)).toEqual([1.2, 2.3]))
it('applies signed offset', () => expect(parseLrc('[offset:-500]\n[00:02]Hello')[0].time).toBe(1.5))
it('ignores invalid tags', () => expect(parseLrc('[00:99]Bad\n[ar:Someone]')).toEqual([]))
it('finds active line', () => {
  const lines = [
    { time: 2, text: 'a' },
    { time: 4, text: 'b' },
  ]
  expect(lyricAt(lines, 1)).toBe(-1)
  expect(lyricAt(lines, 3)).toBe(0)
  expect(lyricAt(lines, 4)).toBe(1)
})
