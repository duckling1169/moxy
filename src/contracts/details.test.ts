import { expect, it } from 'vitest'
import { splitDetails } from './details.js'

it('splits a trailing block on its own lines', () => {
  expect(splitDetails('Main\r\n[[details]]\r\nMore\r\n[[/details]]\r\n')).toEqual({ main: 'Main', details: 'More' })
})

it.each(['See [[details]]', 'Main\n[[details]]\nunfinished', '[[details]]\nMore\n[[/details]]\nAfter'])('preserves ordinary text', text => {
  expect(splitDetails(text)).toEqual({ main: text, details: null })
})
