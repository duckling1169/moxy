import { expect, it } from 'vitest'
import { parseCollapse } from './collapse.js'

it.each([null, 'ordinary', 'mid [[collapse: example]]', '[[collapse:  ]]', '[[collapse: unfinished', '[[collapse: two\nlines]]'])(
  'preserves literal output %s',
  output => {
    expect(parseCollapse(output)).toEqual({ output, summary: null })
  },
)

it('keeps a directive-only ping readable when expanded', () => {
  expect(parseCollapse('[[collapse:  Started worker  ]]')).toEqual({ summary: 'Started worker', output: 'Started worker' })
})
