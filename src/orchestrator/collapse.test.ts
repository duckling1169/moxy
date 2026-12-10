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

it('removes an embedded standalone progress directive without folding the result', () => {
  expect(
    parseCollapse(
      'Progress prose\n[[collapse: Best next step is automatic failover]]\nAnswer\n[[details]]\nSupporting info\n[[/details]]\n\nWant failover?',
    ),
  ).toEqual({ output: 'Progress prose\nAnswer\n[[details]]\nSupporting info\n[[/details]]\n\nWant failover?', summary: null })
})

it('preserves fenced collapse examples', () => {
  const output = 'Example\n```\n[[collapse: example]]\n```'
  expect(parseCollapse(output)).toEqual({ output, summary: null })
})

it('keeps collapse tags inside a longer fence', () => {
  const output = 'Example\n````\n```\n[[collapse: example]]\n````'
  expect(parseCollapse(output)).toEqual({ output, summary: null })
})
