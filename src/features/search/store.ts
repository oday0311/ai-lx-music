import { reactive } from 'vue'
import { errorMessage } from '../../domain/music'
export function createSearchController<T>() {
  const state = reactive({ value: null as T | null, loading: false, error: '' })
  let generation = 0
  let controller: AbortController | null = null
  return {
    state,
    async run(request: (signal: AbortSignal) => Promise<T>) {
      controller?.abort()
      controller = new AbortController()
      const version = ++generation
      state.loading = true
      state.error = ''
      try {
        const result = await request(controller.signal)
        if (version === generation) state.value = result as any
      } catch (e) {
        if (version === generation) state.error = errorMessage(e)
      } finally {
        if (version === generation) state.loading = false
      }
    },
    cancel() {
      controller?.abort()
      generation++
      state.loading = false
    },
  }
}
