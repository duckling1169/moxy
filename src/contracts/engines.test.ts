import { describe, expect, it } from 'vitest'
import { sharedEngine } from './engines.js'

describe('sharedEngine', () => {
  it('returns the single engine when all runs share one', () => {
    expect(sharedEngine([{ engine: 'claude' }, { engine: 'claude' }])).toBe('claude')
  })

  it('reports mixed engines and no runs', () => {
    expect(sharedEngine([{ engine: 'agy' }, { engine: 'claude' }])).toBe('mixed')
    expect(sharedEngine([])).toBeNull()
  })
})
