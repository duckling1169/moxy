import { describe, expect, it } from 'vitest'

import { AcpAdapter } from './adapter.js'
import { fakeAcpAgent } from './fake-agent.js'
import type { FakeAcpOptions } from './fake-agent.js'

function adapterWith(options: FakeAcpOptions) {
  const fake = fakeAcpAgent(options)
  const adapter = new AcpAdapter({ spawn: fake.spawn, stopGraceMs: 50, commandFor: () => ({ command: 'engine', args: ['acp'] }) })
  return { ...fake, adapter }
}

const sessionOptions = { engine: 'codex', cwd: '/work', systemPrompt: '', timeoutMs: 60_000 } as const

describe('AcpAdapter interrupt', () => {
  it('waits for the running tool step, then cancels without closing the session', async () => {
    const { adapter, log } = adapterWith({ hang: true, runningTool: { finishAfterMs: 150 } })
    const session = await adapter.newSession(sessionOptions)
    const turn = session.prompt('Work')
    await expect.poll(() => log.prompts.length).toBeGreaterThan(0)
    const startedAt = Date.now()
    await session.interrupt?.({ stepWaitMs: 3000 })

    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(100)
    expect(log.cancelled).toBe(1)
    expect(log.killed).toBe(0)
    expect(await turn).toMatchObject({ stopReason: 'cancelled', nativeSessionId: session.id })
    await session.close()
  })

  it('does not cancel while the tool step outlasts the wait', async () => {
    const { adapter, log } = adapterWith({ hang: true, runningTool: {} })
    const session = await adapter.newSession(sessionOptions)
    const turn = session.prompt('Work')
    await expect.poll(() => log.prompts.length).toBeGreaterThan(0)
    await expect.poll(async () => (await session.latestStep?.())?.text).toBe('Run a long command')
    await expect(session.interrupt?.({ stepWaitMs: 100 })).rejects.toThrow('still inside a tool step')
    expect(log.cancelled).toBe(0)

    await session.cancel()
    await turn
  })

  it('closes the session and fails when the engine ignores the cancel', async () => {
    const { adapter, log } = adapterWith({ hang: true, ignoreCancel: true })
    const session = await adapter.newSession(sessionOptions)
    const turn = session.prompt('Work')
    await expect.poll(() => log.prompts.length).toBeGreaterThan(0)
    await expect(session.interrupt?.({ stepWaitMs: 1000 })).rejects.toThrow('ignored the cancel request')

    expect(log.cancelled).toBe(1)
    expect(log.killed).toBe(1)
    expect(await turn).toMatchObject({ stopReason: 'cancelled' })
  })

  it('finds nothing to interrupt when the turn already ended', async () => {
    const { adapter, log } = adapterWith({})
    const session = await adapter.newSession(sessionOptions)
    await session.prompt('Quick')
    await session.interrupt?.({ stepWaitMs: 100 })
    expect(log.cancelled).toBe(0)
    await session.close()
  })
})
