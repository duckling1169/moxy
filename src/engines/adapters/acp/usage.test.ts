import { expect, it } from 'vitest'

import { promptUsage } from './usage.js'

const response = {
  stopReason: 'end_turn',
  usage: { totalTokens: 90, inputTokens: 50, cachedReadTokens: 20, outputTokens: 10, thoughtTokens: 6 },
}

it('keeps thought tokens inside codex output and adds them for other engines', () => {
  expect(promptUsage(response, 'codex')).toEqual({ calls: null, input: 50, cacheRead: 20, cacheWrite: null, output: 10 })
  expect(promptUsage(response, 'agy')).toEqual({ calls: null, input: 50, cacheRead: 20, cacheWrite: null, output: 16 })
})

it('returns nothing when the response has no usable usage', () => {
  expect(promptUsage({ stopReason: 'end_turn' }, 'agy')).toBeUndefined()
  expect(promptUsage({ usage: { inputTokens: -1, outputTokens: 'many' } }, 'agy')).toBeUndefined()
  expect(promptUsage(null, 'agy')).toBeUndefined()
})
