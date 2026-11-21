import { describe, expect, it } from 'vitest'

import { FakeAdapter } from '../../testing/fake-adapter.js'
import { createEngineAdapters } from './registry.js'

describe('createEngineAdapters', () => {
  it('routes engines to their configured adapter kind', () => {
    const acp = new FakeAdapter()
    const claw = new FakeAdapter()
    const adapters = createEngineAdapters({ acp, claw })
    for (const engine of ['codex', 'agy'] as const) {
      expect(adapters.forEngine(engine)).toBe(acp)
    }
    expect(adapters.forEngine('claude')).toBe(claw)
  })

  it('reconciles sessions across all adapters', async () => {
    const acp = new FakeAdapter()
    const claw = new FakeAdapter()
    acp.orphanedSessions.add('moxy-w-acp1')
    claw.orphanedSessions.add('moxy-w-claw1')
    const adapters = createEngineAdapters({ acp, claw })
    expect((await adapters.reconcileSessions('moxy-w-')).sort()).toEqual(['moxy-w-acp1', 'moxy-w-claw1'])
  })
})
