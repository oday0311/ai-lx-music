import { shallowReactive } from 'vue'
import { errorMessage } from '../../domain/music'
export function createDiscoveryController<T>() {
  const state = shallowReactive({ value: null as T | null, loading: false, error: '' })
  let generation = 0
  let active: AbortController | undefined
  return {
    state,
    async run(request: (signal: AbortSignal) => Promise<T>) {
      active?.abort()
      const current = ++generation
      active = new AbortController()
      state.value = null
      state.error = ''
      state.loading = true
      try {
        const value = await request(active.signal)
        if (current === generation) state.value = value
      } catch (e) {
        if (current === generation) state.error = errorMessage(e)
      } finally {
        if (current === generation) state.loading = false
      }
    },
    cancel() {
      generation++
      active?.abort()
      state.value = null
      state.loading = false
      state.error = ''
    },
  }
}
