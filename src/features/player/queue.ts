export type PlayMode = 'sequence' | 'repeat-one' | 'repeat-all'
export function nextIndex(index: number, length: number, mode: PlayMode): number | null {
  if (length <= 0) return null
  if (mode === 'repeat-one' && index >= 0 && index < length) return index
  if (index + 1 < length) return Math.max(0, index + 1)
  return mode === 'repeat-all' ? 0 : null
}
