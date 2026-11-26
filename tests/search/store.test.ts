import { expect, it } from 'vitest'
import { createSearchController } from '../../src/features/search/store'
it('discards an older request completing last', async () => {
  let a!: (v: string) => void
  const controller = createSearchController<string>()
  const old = controller.run(() => new Promise<string>((r) => (a = r)))
  const recent = controller.run(async () => 'B')
  await recent
  a('A')
  await old
  expect(controller.state.value).toBe('B')
})
