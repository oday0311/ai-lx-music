import { expect, it } from 'vitest'
import { nextIndex } from '../../src/features/player/queue'
it('stops at sequential end', () => expect(nextIndex(1, 2, 'sequence')).toBeNull())
it('wraps repeat-all', () => expect(nextIndex(1, 2, 'repeat-all')).toBe(0))
it('repeats one', () => expect(nextIndex(1, 2, 'repeat-one')).toBe(1))
it('handles empty queue', () => expect(nextIndex(0, 0, 'repeat-all')).toBeNull())
