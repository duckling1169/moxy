import { expect, it } from 'vitest'
import { parseCollapse } from './collapse.js'
import { parseSuggest } from './suggest.js'

it('extracts a suggestion and strips its line', () => {
  expect(parseSuggest('Done.\n[[suggest: merge it]]')).toEqual({ output: 'Done.', suggestion: 'merge it' })
})

it('ignores an empty marker', () => {
  expect(parseSuggest('Done.\n[[suggest:   ]]')).toEqual({ output: 'Done.', suggestion: null })
})

it('leaves output without a marker alone', () => {
  expect(parseSuggest('Done.')).toEqual({ output: 'Done.', suggestion: null })
  expect(parseSuggest(null)).toEqual({ output: null, suggestion: null })
})

it('caps an overlong suggestion', () => {
  const { suggestion } = parseSuggest(`Done.\n[[suggest: ${'a'.repeat(200)}]]`)
  expect(suggestion).toBe('a'.repeat(80))
})

it('keeps fenced examples', () => {
  const output = 'Example\n```\n[[suggest: nope]]\n```'
  expect(parseSuggest(output)).toEqual({ output, suggestion: null })
})

it('works together with a collapse marker', () => {
  const parsed = parseSuggest('[[collapse: Started]]\nWorker is running.\n[[suggest: check on it]]')
  expect(parsed.suggestion).toBe('check on it')
  expect(parseCollapse(parsed.output)).toEqual({ summary: 'Started', output: 'Worker is running.' })
})
