import { expect, it } from 'vitest'

import { buildChanged } from './web-build'

it('requires two known and different entry scripts to reload', () => {
  expect(buildChanged('/a.js', '/b.js')).toBe(true)
  expect(buildChanged('/a.js', '/a.js')).toBe(false)
  expect(buildChanged(null, '/b.js')).toBe(false)
  expect(buildChanged('/a.js', null)).toBe(false)
})
