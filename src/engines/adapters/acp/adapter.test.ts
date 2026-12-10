import { describe, expect, it } from 'vitest'

import type { SessionOptions, SessionUpdate } from '../adapter.js'
import { AcpAdapter } from './adapter.js'
import { fakeAcpAgent } from './fake-agent.js'
import type { FakeAcpOptions } from './fake-agent.js'

const SYSTEM_PROMPT = 'You are Moxy.'
const mcp = { url: 'http://127.0.0.1:18797/mcp', token: 'secret' }

function sessionOptions(overrides: Partial<SessionOptions> = {}): SessionOptions {
  return {
    engine: 'codex',
    cwd: '/work',
    model: null,
    effort: null,
    systemPrompt: SYSTEM_PROMPT,
    mcp,
    timeoutMs: 60_000,
    ...overrides,
  }
}

function adapterWith(options: FakeAcpOptions = {}) {
  const fake = fakeAcpAgent(options)
  const adapter = new AcpAdapter({
    spawn: fake.spawn,
    stopGraceMs: 50,
    commandFor: () => ({ command: 'engine', args: ['acp'] }),
  })
  return { ...fake, adapter }
}

describe('AcpAdapter', () => {
  const modes = {
    currentModeId: 'agent',
    availableModes: [
      { id: 'agent', name: 'Auto review' },
      { id: 'agent-full-access', name: 'Full access' },
    ],
  }

  it.each(['new', 'load'] as const)('selects full access for a %s session', async kind => {
    const { adapter, log } = adapterWith({ modes, loadSession: true })
    const session = kind === 'new' ? await adapter.newSession(sessionOptions()) : await adapter.loadSession('native-7', sessionOptions())
    expect(log.modes).toEqual([{ sessionId: session.id, modeId: 'agent-full-access' }])
    await session.close()
  })

  it('leaves the default mode for auto permissions', async () => {
    const { adapter, log } = adapterWith({ modes })
    const session = await adapter.newSession(sessionOptions({ engine: 'claude' }))
    expect(log.modes).toEqual([])
    await session.close()
  })

  it('selects a full-access config option when modes are only advertised as configuration', async () => {
    const { adapter, log } = adapterWith({
      configOptions: [
        {
          id: 'mode',
          name: 'Mode',
          category: 'mode',
          type: 'select',
          currentValue: 'agent',
          options: [
            { value: 'agent', name: 'Agent' },
            { value: 'full_access', name: 'Full access' },
          ],
        },
      ],
    })
    const session = await adapter.newSession(sessionOptions())
    expect(log.configs).toEqual([{ configId: 'mode', value: 'full_access' }])
    await session.close()
  })

  it('selects agy auto mode, which asks before risky actions, for full access', async () => {
    const { adapter, log } = adapterWith({
      modes: {
        currentModeId: 'default',
        availableModes: [
          { id: 'default', name: 'Default' },
          { id: 'accept-edits', name: 'Accept edits' },
          { id: 'auto', name: 'Auto' },
          { id: 'plan', name: 'Plan' },
        ],
      },
    })
    const session = await adapter.newSession(sessionOptions({ engine: 'agy' }))
    expect(log.modes).toEqual([{ sessionId: session.id, modeId: 'auto' }])
    await session.close()
  })

  it('rejects a full access session when advertised modes lack full access', async () => {
    const firstMode = modes.availableModes[0]
    if (!firstMode) throw new Error('Expected a sample mode')
    const { adapter, log } = adapterWith({ modes: { ...modes, availableModes: [firstMode] } })
    await expect(adapter.newSession(sessionOptions())).rejects.toThrow('codex has no full-access session mode')
    expect(log.killed).toBe(1)
  })

  it('starts a new session, prepends system prompt when unsupported, bridges MCP over stdio and closes the process', async () => {
    const { adapter, log } = adapterWith({ reply: 'All good.' })
    const session = await adapter.newSession(sessionOptions({ engine: 'agy' }))
    expect(session.loaded).toBe(false)
    expect(session.id).toBe('fake-1')
    const reply = await session.prompt('Hello')
    await session.close()
    expect(reply).toEqual({
      diagnostics: { stopReason: 'end_turn', toolSteps: [], toolStepCount: 0, warnings: [] },
      stopReason: 'end_turn',
      output: 'All good.',
      error: null,
      nativeSessionId: 'fake-1',
    })
    expect(log.spawned).toEqual([{ command: 'engine', args: ['acp'], cwd: '/work' }])
    expect(log.prompts[0]?.text).toBe(`${SYSTEM_PROMPT}\n\nHello`)
    expect(log.newSessions[0]?.mcpServers[0]).toMatchObject({ name: 'moxy', env: [{ name: 'MOXY_AUTHORIZATION', value: 'Bearer secret' }] })
    expect(log.killed).toBe(1)
  })

  it('runs a worker session without MCP servers and streams tool steps', async () => {
    const { adapter, log } = adapterWith({ toolCallFirst: true, reply: 'Looks fine.' })
    const session = await adapter.newSession(sessionOptions({ engine: 'codex', mcp: undefined }))
    const updates: SessionUpdate[] = []
    const reply = await session.prompt('Check the diff', update => updates.push(update))
    expect(reply.output).toBe('Checking the diff.\n\nLooks fine.')
    expect(await session.latestStep?.()).toMatchObject({ text: 'Read the diff' })
    expect(updates.some(update => update.kind === 'step' && update.step.text === 'Read the diff')).toBe(true)
    expect(log.newSessions[0]?.mcpServers).toEqual([])
    await session.close()
  })

  it('preserves LaTeX across ACP message chunks', async () => {
    const math = String.raw`\[\frac{4}{3}\approx 1.33\]`
    const { adapter } = adapterWith({ reply: math })
    const session = await adapter.newSession(sessionOptions({ engine: 'codex' }))
    const chunks: string[] = []
    const reply = await session.prompt('Show the slope', update => {
      if (update.kind === 'text') chunks.push(update.text)
    })
    await session.close()
    expect(chunks).toHaveLength(2)
    expect(chunks.join('')).toBe(math)
    expect(reply.output).toBe(math)
  })

  it('loads the earlier session over HTTP MCP with an appended system prompt', async () => {
    const { adapter, log } = adapterWith({ http: true, loadSession: true, systemPrompt: true, reply: 'Again.' })
    const session = await adapter.loadSession('native-7', sessionOptions({ engine: 'codex' }))
    expect(session.loaded).toBe(true)
    const reply = await session.prompt('Hello')
    await session.close()
    expect(reply).toEqual({
      diagnostics: { stopReason: 'end_turn', toolSteps: [], toolStepCount: 0, warnings: [] },
      stopReason: 'end_turn',
      output: 'Again.',
      error: null,
      nativeSessionId: 'native-7',
    })
    expect(log.loads).toMatchObject([{ sessionId: 'native-7', systemPrompt: `append: ${SYSTEM_PROMPT}` }])
    expect(log.loads[0]?.mcpServers[0]).toEqual({
      type: 'http',
      name: 'moxy',
      url: mcp.url,
      headers: [{ name: 'Authorization', value: 'Bearer secret' }],
    })
    expect(log.prompts[0]?.text).toBe('Hello')
  })

  it.each([{ loadSession: true, failLoadSession: true }, { loadSession: false }])(
    'falls back to a fresh session with loaded=false when loadSession is unavailable or fails: %j',
    async options => {
      const { adapter, log } = adapterWith(options)
      const session = await adapter.loadSession('lost-session', sessionOptions({ engine: 'codex' }))
      expect(session.loaded).toBe(false)
      expect(session.id).toBe('fake-1')
      const reply = await session.prompt('Hello')
      await session.close()
      expect(reply).toMatchObject({ error: null, nativeSessionId: 'fake-1' })
      expect(log.prompts[0]?.text).toBe(`${SYSTEM_PROMPT}\n\nHello`)
      expect(log.newSessions).toHaveLength(1)
    },
  )

  it('chooses the model and effort, and refuses an unknown model', async () => {
    const model = {
      id: 'model',
      name: 'Model',
      category: 'model',
      type: 'select' as const,
      currentValue: 'a',
      options: [
        { value: 'a', name: 'A' },
        { value: 'b', name: 'B' },
      ],
    }
    const effort = (value: string) => ({
      id: 'effort',
      name: 'Effort',
      category: 'thought_level',
      type: 'select' as const,
      currentValue: 'default',
      options: [
        { value: 'default', name: 'Default' },
        { value, name: value },
      ],
    })
    const chosen = adapterWith({ configOptions: [model, effort('high')], configOptionsByModel: { b: [model, effort('medium')] } })
    const session = await chosen.adapter.newSession(sessionOptions({ engine: 'codex', model: 'b', effort: 'medium' }))
    expect((await session.prompt('Hello')).error).toBeNull()
    await session.close()
    expect(chosen.log.configs).toEqual([
      { configId: 'model', value: 'b' },
      { configId: 'effort', value: 'medium' },
    ])

    const refused = adapterWith({ configOptions: [model] })
    await expect(refused.adapter.newSession(sessionOptions({ engine: 'agy', model: 'c' }))).rejects.toThrow(
      'agy has no model "c"; it offers a, b',
    )
    expect(refused.log.killed).toBe(1)
  })

  it('allows tool permissions and cancels a running turn', async () => {
    const permitted = adapterWith({ askPermission: true, reply: 'Done.' })
    const s1 = await permitted.adapter.newSession(sessionOptions({ engine: 'agy' }))
    await s1.prompt('Hello')
    await s1.close()
    expect(permitted.log.permission).toEqual({ outcome: 'selected', optionId: 'yes' })

    const hanging = adapterWith({ hang: true })
    const s2 = await hanging.adapter.newSession(sessionOptions({ engine: 'agy' }))
    const pending = s2.prompt('Hello')
    await expect.poll(() => hanging.log.prompts.length).toBeGreaterThan(0)
    await s2.cancel()
    expect(await pending).toMatchObject({ stopReason: 'cancelled', error: 'stopped' })
    expect(hanging.log.cancelled).toBe(1)
  })

  it('reports the per-turn token usage an agent sends with its prompt response', async () => {
    const codex = adapterWith({
      usage: { totalTokens: 1500, inputTokens: 1000, cachedReadTokens: 400, cachedWriteTokens: 50, outputTokens: 100, thoughtTokens: 30 },
    })
    const session = await codex.adapter.newSession(sessionOptions({ engine: 'codex' }))
    expect((await session.prompt('Hello')).usage).toEqual({ calls: null, input: 1000, cacheRead: 400, cacheWrite: 50, output: 100 })
    await session.close()
    const quiet = adapterWith()
    const other = await quiet.adapter.newSession(sessionOptions())
    expect((await other.prompt('Hello')).usage).toBeUndefined()
    await other.close()
  })

  it('reports valid context occupancy and ignores invalid or foreign session usage', async () => {
    const valid = adapterWith({ usageUpdates: [{ used: 900, size: 1000 }], reply: 'Done.' })
    const s1 = await valid.adapter.newSession(sessionOptions())
    const r1 = await s1.prompt('Hello')
    await s1.close()
    expect(r1).toEqual({
      diagnostics: { stopReason: 'end_turn', toolSteps: [], toolStepCount: 0, warnings: [] },
      stopReason: 'end_turn',
      output: 'Done.',
      error: null,
      nativeSessionId: 'fake-1',
      context: { used: 900, limit: 1000 },
    })

    const invalid = adapterWith({
      usageUpdates: [
        { used: 4, size: 0 },
        { used: -1, size: 100 },
        { used: 90, size: 100, sessionId: 'other' },
      ],
    })
    const s2 = await invalid.adapter.newSession(sessionOptions())
    const r2 = await s2.prompt('Hello')
    await s2.close()
    expect(r2).not.toHaveProperty('context')
  })
})
