import { describe, expect, it } from 'vitest'

import type { SessionOptions } from '../adapter.js'
import { AcpAdapter } from './adapter.js'
import { fakeAcpAgent } from './fake-agent.js'
import type { FakeAcpOptions } from './fake-agent.js'

function sessionOptions(engine: SessionOptions['engine']): SessionOptions {
  return { engine, cwd: '/work', model: null, effort: null, systemPrompt: '', timeoutMs: 60_000 }
}

function adapterWith(options: FakeAcpOptions = {}) {
  const fake = fakeAcpAgent(options)
  return {
    ...fake,
    adapter: new AcpAdapter({ spawn: fake.spawn, stopGraceMs: 50, commandFor: () => ({ command: 'engine', args: ['acp'] }) }),
  }
}

const air = (failure: unknown) => ({ jetbrains: { air: { version: 1, sessionFailure: failure } } })

describe('Codex session failures', () => {
  it('asks Codex for typed session failures but not agy', async () => {
    const codex = adapterWith()
    await (await codex.adapter.newSession(sessionOptions('codex'))).close()
    expect(codex.log.initializes).toMatchObject([{ _meta: { jetbrains: { air: { version: 1, capabilities: ['sessionFailure'] } } } }])
    const agy = adapterWith()
    await (await agy.adapter.newSession(sessionOptions('agy'))).close()
    expect(agy.log.initializes).toHaveLength(1)
    expect(agy.log.initializes[0]).not.toHaveProperty('_meta')
  })

  it('fails an end_turn that carries an error failure', async () => {
    const { adapter } = adapterWith({ reply: 'Partial.', meta: air({ severity: 'error', title: 'Usage limit reached' }) })
    const session = await adapter.newSession(sessionOptions('codex'))
    const turn = await session.prompt('Go')
    await session.close()
    expect(turn).toMatchObject({ stopReason: 'end_turn', output: 'Partial.', error: 'Usage limit reached' })
  })

  it('records no stop reason when the prompt request fails before a reply', async () => {
    const { adapter } = adapterWith({ failPrompt: true, toolCallFirst: true, stderr: 'bridge stderr' })
    const session = await adapter.newSession(sessionOptions('codex'))
    const turn = await session.prompt('Go')
    await session.close()
    expect(turn.diagnostics).toEqual({
      stopReason: null,
      toolStepCount: 1,
      toolSteps: [{ title: 'Read the diff', status: 'completed' }],
      warnings: ['bridge stderr'],
    })
  })

  it('names the failure when it has no title', async () => {
    const { adapter } = adapterWith({ meta: air({ severity: 'error' }) })
    const session = await adapter.newSession(sessionOptions('codex'))
    const turn = await session.prompt('Go')
    await session.close()
    expect(turn.error).toBe('Codex reported a failed turn')
  })

  it.each([
    ['no metadata', undefined],
    ['a warning', air({ severity: 'warning', title: 'Retrying' })],
    ['malformed metadata', { jetbrains: { air: 'nope' } }],
  ])('keeps an end_turn with %s completed', async (_name, meta) => {
    const { adapter } = adapterWith({ reply: 'Fine.', ...(meta ? { meta } : {}) })
    const session = await adapter.newSession(sessionOptions('codex'))
    const turn = await session.prompt('Go')
    await session.close()
    expect(turn).toEqual({
      diagnostics: {
        stopReason: 'end_turn',
        toolSteps: [],
        toolStepCount: 0,
        warnings: _name === 'a warning' ? ['warning: Retrying'] : [],
      },
      stopReason: 'end_turn',
      output: 'Fine.',
      error: null,
      nativeSessionId: 'fake-1',
    })
  })

  it('keeps the stop reason error for a cancelled turn', async () => {
    const { adapter } = adapterWith({ stopReason: 'cancelled', meta: air({ severity: 'error', title: 'Ignored' }) })
    const session = await adapter.newSession(sessionOptions('codex'))
    const turn = await session.prompt('Go')
    await session.close()
    expect(turn).toMatchObject({ stopReason: 'cancelled', error: 'stopped' })
  })
})
