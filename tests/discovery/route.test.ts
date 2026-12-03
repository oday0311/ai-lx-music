import { it, expect } from 'vitest'
import { discoveryQuery, discoveryId } from '../../src/features/discovery/route'
it('validates the same page bounds as native API and requires numeric ids', () => {
  expect(discoveryQuery({ page: '1000' }).page).toBe(1000)
  expect(() => discoveryQuery({ page: '1001' })).toThrow()
  for (const id of [null, '0', 'x', ['1', '2']]) expect(() => discoveryId({ id })).toThrow()
})

it('accepts all migrated discovery platforms', () => {
  for (const source of ['tx', 'wy', 'mg']) expect(discoveryQuery({ source }).source).toBe(source)
})
