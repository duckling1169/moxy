import { expect, it } from 'vitest'

import { begin, endMeasured, measured, occupied, open, turn } from './rotation-fixtures.js'

it('takes agy baseline from end-of-first-turn occupancy and rotates at exactly four times it', async () => {
  for (const [last, rotated] of [
    [399_999, false],
    [400_000, true],
    [700_000, true],
  ] as const) {
    const { conversation } = await open()
    conversation.configure({ engine: 'agy', model: null, effort: null })
    turn(conversation, 'one', { ...measured(100_000, 100_000), ...occupied(100_000) })
    expect(conversation.orchestrator()).toMatchObject({ baselineTokens: 100_000, contextTokens: 100_000 })
    turn(conversation, 'two', { ...measured(null, last), ...occupied(last) })
    expect(conversation.orchestrator().baselineTokens).toBe(100_000)
    expect(begin(conversation, 'three').nativeSessionId).toBe(rotated ? null : 'native')
  }
})

it('rotates agy at 50% of the reported window before four times the baseline when the window is smaller', async () => {
  for (const [used, rotated] of [
    [499_999, false],
    [500_000, true],
  ] as const) {
    const { conversation } = await open()
    conversation.configure({ engine: 'agy', model: null, effort: null })
    turn(conversation, 'one', { ...measured(100_000, 100_000), ...occupied(100_000) })
    turn(conversation, 'two', { ...measured(null, 300_000), ...occupied(used) })
    expect(begin(conversation, 'three').nativeSessionId).toBe(rotated ? null : 'native')
  }
})

it('keeps the 20-turn fallback for agy when occupancy readings are missing', async () => {
  for (const readings of [{}, measured(100_000, null), measured(null, 100_000)]) {
    const { conversation } = await open()
    conversation.configure({ engine: 'agy', model: null, effort: null })
    for (let count = 1; count <= 20; count++) {
      expect(begin(conversation, `a-${count}`).nativeSessionId).toBe(count === 1 ? null : 'native')
      endMeasured(conversation, count === 1 ? readings : {})
    }
    expect(begin(conversation, 'after').nativeSessionId).toBeNull()
  }
})
