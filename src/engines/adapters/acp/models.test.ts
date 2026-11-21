import { describe, expect, it } from 'vitest'

import type { SessionConfigOption } from '@agentclientprotocol/sdk'

import { fakeAcpAgent } from './fake-agent.js'
import { probeAcpModels } from './models.js'

const modelConfig: SessionConfigOption = {
  id: 'model',
  name: 'Model',
  category: 'model',
  type: 'select',
  currentValue: 'a',
  options: [
    {
      group: 'available',
      name: 'Available',
      options: [
        { value: 'a', name: 'A' },
        { value: 'b', name: 'B' },
      ],
    },
  ],
}

const effort = (values: string[], currentValue: string): SessionConfigOption => ({
  id: 'effort',
  name: 'Effort',
  category: 'thought_level',
  type: 'select',
  currentValue,
  options: values.map(value => ({ value, name: value })),
})

describe('ACP model probe', () => {
  it('reads model-specific effort without prompting, denies permissions and terminates the process', async () => {
    const fake = fakeAcpAgent({
      configOptions: [modelConfig, effort(['low', 'high'], 'high')],
      configOptionsByModel: { b: [modelConfig, effort(['medium'], 'medium')] },
      permissionOnOpen: true,
    })
    expect(await probeAcpModels({ command: 'fake', args: [] }, { spawn: fake.spawn })).toEqual([
      { id: 'a', label: 'A', efforts: ['low', 'high'], isDefault: true },
      { id: 'b', label: 'B', efforts: ['medium'], isDefault: false },
    ])
    expect(fake.log.prompts).toEqual([])
    expect(fake.log.configs).toEqual([{ configId: 'model', value: 'b' }])
    expect(fake.log.permission).toEqual({ outcome: 'cancelled' })
    expect(fake.log.killed).toBe(1)
    expect(fake.log.newSessions[0]?.mcpServers).toEqual([])
    expect(fake.log.newSessions[0]?.cwd).toMatch(/moxy-probe-/)
  })

  it('bounds a stalled session open and kills it', async () => {
    const fake = fakeAcpAgent({ hangOnOpen: true })
    await expect(probeAcpModels({ command: 'fake', args: [] }, { spawn: fake.spawn, timeoutMs: 20 })).rejects.toThrow('timed out')
    expect(fake.log.killed).toBe(1)
    expect(fake.log.prompts).toEqual([])
  })

  it('keeps the agent default usable when no model list is offered', async () => {
    const fake = fakeAcpAgent()
    expect(await probeAcpModels({ command: 'fake', args: [] }, { spawn: fake.spawn })).toEqual([])
    expect(fake.log.killed).toBe(1)
  })
})
