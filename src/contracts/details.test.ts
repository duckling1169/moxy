import { expect, it } from 'vitest'
import { splitDetails } from './details.js'

it('splits a trailing block on its own lines', () => {
  expect(splitDetails('Main\r\n[[details]]\r\nMore\r\n[[/details]]\r\n')).toEqual({ main: 'Main', details: 'More' })
})

it('preserves ordinary text', () => {
  expect(splitDetails('See [[details]]')).toEqual({ main: 'See [[details]]', details: null })
})

it('folds an unclosed block to the end of the reply', () => {
  expect(splitDetails('Main\n[[details]]\nunfinished\nmore')).toEqual({ main: 'Main', details: 'unfinished\nmore' })
})

it('stops an unclosed block before the suggest line', () => {
  expect(splitDetails('Main\n[[details]]\nunfinished\n[[suggest: next]]')).toEqual({ main: 'Main', details: 'unfinished' })
})

it('hides an unclosed marker with nothing after it', () => {
  expect(splitDetails('Main\n[[details]]')).toEqual({ main: 'Main', details: '' })
})

it('splits supporting details before a trailing question', () => {
  expect(splitDetails('Answer\n[[details]]\nSupporting info\n[[/details]]\n\nWant failover?')).toEqual({
    main: 'Answer\n\nWant failover?',
    details: 'Supporting info',
    before: 'Answer',
    after: 'Want failover?',
  })
})

it.each(['```\n[[details]]\nMore\n[[/details]]\n```', '[[details]]\nMore\n[[details]]\nNested\n[[/details]]'])(
  'preserves fenced or malformed blocks',
  text => {
    expect(splitDetails(text)).toEqual({ main: text, details: null })
  },
)

it('keeps tags inside a longer fence', () => {
  const text = '````\n```\n[[details]]\nMore\n[[/details]]\n````'
  expect(splitDetails(text)).toEqual({ main: text, details: null })
})
