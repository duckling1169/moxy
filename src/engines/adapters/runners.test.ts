import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { describe, expect, it } from 'vitest'

import { fakeAcpAgent } from '../../testing/fake-acp-agent.js'
import type { FakeAcpOptions } from '../../testing/fake-acp-agent.js'
import { FakeClaw } from '../../testing/fake-claw.js'
import { temporaryHome } from '../../testing/harness.js'
import { AcpOrchestrator } from './acp/runner.js'
import type { ClawSendResult, StartSessionOptions } from './claw/client.js'
import { ClawOrchestrator, ORCHESTRATOR_SESSION_PREFIX } from './claw/runner.js'
import type { OrchestratorTurnRequest } from './runner.js'
import { orchestratorRunners } from './runners.js'

const ORCHESTRATOR_PROMPT = 'You are Moxy.'
const mcp = { url: 'http://127.0.0.1:18797/mcp', token: 'secret' }

function request(overrides: Partial<OrchestratorTurnRequest> = {}): OrchestratorTurnRequest {
  return {
    engine: 'claude',
    model: null,
    effort: null,
    nativeSessionId: null,
    cwd: '/work',
    systemPrompt: ORCHESTRATOR_PROMPT,
    message: 'Hello',
    mcp,
    timeoutMs: 60_000,
    ...overrides,
  }
}

async function startedOrchestrator(claw: FakeClaw, index = 0): Promise<string> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const name = claw.starts[index]?.name
    if (name) {
      await claw.turnStarted(name)
      return name
    }
    await sleep(5)
  }
  throw new Error('no orchestrator session started')
}

describe('ClawOrchestrator', () => {
  it.each([undefined, 0, -1, 101, NaN])('keeps occupancy unknown for an unavailable or invalid Claw percentage: %s', async percent => {
    class ContextClaw extends FakeClaw {
      override async status() {
        return { stats: { contextPercent: percent } }
      }
    }
    const claw = new ContextClaw()
    const orchestrator = new ClawOrchestrator(claw, join(await temporaryHome(), 'orchestrator-mcp.json'))
    const pending = orchestrator.run(request())
    const name = await startedOrchestrator(claw)
    claw.answer(name, { output: 'Done.', sessionId: 'native' })
    expect(await pending).not.toHaveProperty('context')
  })

  it('keeps the completed reply when the optional Claw status request fails', async () => {
    class UnavailableClaw extends FakeClaw {
      override status(): Promise<never> {
        return Promise.reject(new Error('status unavailable'))
      }
    }
    const claw = new UnavailableClaw()
    const orchestrator = new ClawOrchestrator(claw, join(await temporaryHome(), 'orchestrator-mcp.json'))
    const pending = orchestrator.run(request())
    const name = await startedOrchestrator(claw)
    claw.answer(name, { output: 'Done.', sessionId: 'native' })
    expect(await pending).toEqual({ output: 'Done.', error: null, nativeSessionId: 'native' })
    expect(claw.stops).toEqual([name])
  })

  it('reads official Claw occupancy before closing the session', async () => {
    class ContextClaw extends FakeClaw {
      async status() {
        return { stats: { contextPercent: 86 } }
      }
    }
    const claw = new ContextClaw()
    const orchestrator = new ClawOrchestrator(claw, join(await temporaryHome(), 'orchestrator-mcp.json'))
    const pending = orchestrator.run(request())
    const name = await startedOrchestrator(claw)
    claw.answer(name, { output: 'Done.', sessionId: 'native' })
    expect(await pending).toMatchObject({ context: { used: 86, limit: 100 } })
  })
  it('never implicitly resumes a crashed registry name and explicitly resumes only the returned native session', async () => {
    class RegistryClaw extends FakeClaw {
      readonly persisted = new Map([
        ['moxy-orchestrator', 'crashed-native'],
        ['moxy-orchestrator-turn-1', 'older-native'],
      ])
      override startSession(options: StartSessionOptions) {
        const resumeSessionId = options.resumeSessionId ?? this.persisted.get(options.name)
        return super.startSession({ ...options, ...(resumeSessionId ? { resumeSessionId } : {}) })
      }
      override answer(name: string, result: ClawSendResult) {
        if (result.sessionId) this.persisted.set(name, result.sessionId)
        super.answer(name, result)
      }
      override async stopSession(name: string) {
        await super.stopSession(name)
        this.persisted.delete(name)
      }
    }
    const claw = new RegistryClaw()
    const orchestrator = new ClawOrchestrator(claw, join(await temporaryHome(), 'orchestrator-mcp.json'))
    const run = orchestrator.run(request({ sessionKey: 'turn-1' }))
    await startedOrchestrator(claw)
    const first = claw.starts[0]!
    claw.answer(first.name, { output: 'Fresh.', sessionId: 'new-native' })
    await run
    expect(first.resumeSessionId).toBeUndefined()
    const continuation = orchestrator.run(request({ sessionKey: 'turn-1', nativeSessionId: 'new-native' }))
    await startedOrchestrator(claw, 1)
    const second = claw.starts[1]!
    claw.answer(second.name, { output: 'Continued.', sessionId: 'new-native' })
    await continuation
    expect(second.name).not.toBe(first.name)
    expect(second.resumeSessionId).toBe('new-native')
    expect(claw.persisted.has(first.name)).toBe(false)
    expect(claw.persisted.has(second.name)).toBe(false)
  })

  it('runs one turn with the moxy MCP server and closes the session', async () => {
    const claw = new FakeClaw()
    const configPath = join(await temporaryHome(), 'orchestrator-mcp.json')
    const orchestrator = new ClawOrchestrator(claw, configPath)
    const reply = orchestrator.run(request({ model: 'opus', nativeSessionId: 'native-0' }))
    const name = await startedOrchestrator(claw)
    claw.answer(name, { output: 'Hi.', sessionId: 'native-1', permissionDenials: [{ toolName: 'Bash' }] })

    expect(await reply).toEqual({ output: 'Hi.\n\n[moxy] 1 tool call(s) were denied: Bash', error: null, nativeSessionId: 'native-1' })
    expect(claw.starts[0]).toMatchObject({
      name: expect.stringMatching(new RegExp(`^${ORCHESTRATOR_SESSION_PREFIX}`)) as unknown,
      model: 'opus',
      resumeSessionId: 'native-0',
      mcpConfig: configPath,
      allowedTools: ['mcp__moxy'],
      disallowedTools: ['Agent', 'Task'],
      appendSystemPrompt: ORCHESTRATOR_PROMPT,
    })
    expect(JSON.parse(await readFile(configPath, 'utf8'))).toEqual({
      mcpServers: { moxy: { type: 'http', url: mcp.url, headers: { Authorization: 'Bearer secret' } } },
    })
    expect(claw.stops).toEqual([name])
  })

  it('returns a failure as a reply instead of throwing', async () => {
    const claw = new FakeClaw()
    const orchestrator = new ClawOrchestrator(claw, join(await temporaryHome(), 'orchestrator-mcp.json'))
    const reply = orchestrator.run(request())
    const name = await startedOrchestrator(claw)
    claw.fail(name, new Error('engine crashed'))
    expect(await reply).toEqual({ output: '', error: 'engine crashed', nativeSessionId: null })
  })

  it('reports the returned native session without inventing context occupancy from billable usage', async () => {
    const claw = new FakeClaw()
    const orchestrator = new ClawOrchestrator(claw, join(await temporaryHome(), 'orchestrator-mcp.json'))
    const pending = orchestrator.run(request({ nativeSessionId: 'old-native' }))
    const name = await startedOrchestrator(claw)
    const returned = { output: 'Done.', sessionId: 'actual-native', usage: { tokensIn: 900000, tokensOut: 10000, costUsd: 2 } }
    claw.answer(name, returned)
    expect(await pending).toEqual({ output: 'Done.', error: null, nativeSessionId: 'actual-native' })
  })

  it('stops the currently running unique transport session', async () => {
    const claw = new FakeClaw()
    const orchestrator = new ClawOrchestrator(claw, join(await temporaryHome(), 'orchestrator-mcp.json'))
    const pending = orchestrator.run(request({ sessionKey: 'turn-2' }))
    const name = await startedOrchestrator(claw)
    await orchestrator.stop()
    expect((await pending).error).toMatch(/stopped/)
    expect(claw.stops.length).toBeGreaterThan(0)
    expect(claw.stops.every(stopped => stopped === name)).toBe(true)
  })
})

describe('AcpOrchestrator', () => {
  const runnerWith = (options: FakeAcpOptions = {}) => {
    const fake = fakeAcpAgent(options)
    return { ...fake, runner: new AcpOrchestrator({ command: 'engine', args: ['acp'] }, { spawn: fake.spawn, stopGraceMs: 50 }) }
  }

  it('counts tool inputs and results without counting repeated snapshots twice', async () => {
    const updates = [
      { sessionUpdate: 'tool_call' as const, toolCallId: 'bash', title: 'Bash', rawInput: { command: 'test' } },
      { sessionUpdate: 'tool_call_update' as const, toolCallId: 'bash', rawOutput: 'x'.repeat(5000) },
      { sessionUpdate: 'tool_call_update' as const, toolCallId: 'bash', rawOutput: 'x'.repeat(10000) },
      { sessionUpdate: 'tool_call_update' as const, toolCallId: 'bash', rawOutput: 'x'.repeat(10000) },
    ]
    const { runner } = runnerWith({ toolUpdates: updates })
    const reply = await runner.run(request({ engine: 'codex' }))
    expect(reply.toolChars).toBe(JSON.stringify({ command: 'test' }).length + JSON.stringify('x'.repeat(10000)).length)
  })

  it('starts a new session, puts the prompt in the first message and bridges MCP over stdio', async () => {
    const { runner, log } = runnerWith({ reply: 'All good.' })
    expect(await runner.run(request({ engine: 'agy' }))).toEqual({ output: 'All good.', error: null, nativeSessionId: 'fake-1' })
    expect(log.spawned).toEqual([{ command: 'engine', args: ['acp'], cwd: '/work' }])
    expect(log.prompts[0]?.text).toBe(`${ORCHESTRATOR_PROMPT}\n\nHello`)
    expect(log.newSessions[0]?.mcpServers[0]).toMatchObject({ name: 'moxy', env: [{ name: 'MOXY_AUTHORIZATION', value: 'Bearer secret' }] })
    expect(log.killed).toBe(1)
  })

  it('loads the earlier session over HTTP MCP with an appended system prompt', async () => {
    const { runner, log } = runnerWith({ http: true, loadSession: true, systemPrompt: true, reply: 'Again.' })
    const reply = await runner.run(request({ engine: 'codex', nativeSessionId: 'native-7' }))
    expect(reply).toEqual({ output: 'Again.', error: null, nativeSessionId: 'native-7' })
    expect(log.loads).toMatchObject([{ sessionId: 'native-7', systemPrompt: `append: ${ORCHESTRATOR_PROMPT}` }])
    expect(log.loads[0]?.mcpServers[0]).toEqual({
      type: 'http',
      name: 'moxy',
      url: mcp.url,
      headers: [{ name: 'Authorization', value: 'Bearer secret' }],
    })
    expect(log.prompts[0]?.text).toBe('Hello')
  })

  it.each([{ loadSession: true, failLoadSession: true }, { loadSession: false }])(
    'restores task records and history when a native session cannot be loaded: %j',
    async options => {
      const { runner, log } = runnerWith(options)
      const freshContext = 'Task: preserve the agreed plan.\nRecent user message: keep the requested test coverage.'
      expect(await runner.run(request({ engine: 'codex', nativeSessionId: 'lost-session', freshContext }))).toMatchObject({
        error: null,
        nativeSessionId: 'fake-1',
      })
      expect(log.prompts[0]?.text).toBe(`${ORCHESTRATOR_PROMPT}\n\n${freshContext}\n\nHello`)
      expect(log.prompts).toHaveLength(1)
      expect(log.newSessions).toHaveLength(1)
    },
  )

  it('does not duplicate fresh context when the initial message is already seeded', async () => {
    const { runner, log } = runnerWith()
    await runner.run(request({ engine: 'codex', message: 'Task context\n\nHello', freshContext: 'Task context' }))
    expect(log.prompts[0]?.text).toBe(`${ORCHESTRATOR_PROMPT}\n\nTask context\n\nHello`)
  })

  it('chooses the model and refuses one the engine does not offer', async () => {
    const configOptions = [
      {
        id: 'model',
        name: 'Model',
        category: 'model',
        type: 'select' as const,
        currentValue: 'a',
        options: [
          { value: 'a', name: 'A' },
          { value: 'b', name: 'B' },
        ],
      },
    ]
    const chosen = runnerWith({ configOptions })
    await chosen.runner.run(request({ engine: 'kimi', model: 'b' }))
    expect(chosen.log.configs).toEqual([{ configId: 'model', value: 'b' }])

    const refused = runnerWith({ configOptions })
    expect((await refused.runner.run(request({ engine: 'kimi', model: 'c' }))).error).toBe('kimi has no model "c"; it offers a, b')
  })

  it('allows tool permissions and keeps text after a tool call as its own paragraph', async () => {
    const { runner, log } = runnerWith({ askPermission: true, toolCallFirst: true, reply: 'Looks fine.' })
    expect((await runner.run(request({ engine: 'agy' }))).output).toBe('Checking the diff.\n\nLooks fine.')
    expect(log.permission).toEqual({ outcome: 'selected', optionId: 'yes' })
  })

  it('chooses effort from the selected model configuration', async () => {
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
    const { runner, log } = runnerWith({ configOptions: [model, effort('high')], configOptionsByModel: { b: [model, effort('medium')] } })
    expect((await runner.run(request({ engine: 'codex', model: 'b', effort: 'medium' }))).error).toBeNull()
    expect(log.configs).toEqual([
      { configId: 'model', value: 'b' },
      { configId: 'effort', value: 'medium' },
    ])
  })

  it('cancels a running turn on stop', async () => {
    const { runner, log } = runnerWith({ hang: true })
    const reply = runner.run(request({ engine: 'agy' }))
    await expect.poll(() => log.prompts.length).toBeGreaterThan(0)
    await runner.stop()
    expect(await reply).toMatchObject({ error: 'stopped' })
    expect(log.cancelled).toBe(1)
  })

  it('reports official context occupancy for this session without treating usage as a text separator', async () => {
    const { runner } = runnerWith({ usageUpdates: [{ used: 900, size: 1000 }], reply: 'Done.' })
    expect(await runner.run(request({ engine: 'codex' }))).toEqual({
      output: 'Done.',
      error: null,
      nativeSessionId: 'fake-1',
      context: { used: 900, limit: 1000 },
    })
  })

  it('ignores invalid or foreign session usage instead of inventing context limits', async () => {
    const { runner } = runnerWith({
      usageUpdates: [
        { used: 4, size: 0 },
        { used: -1, size: 100 },
        { used: 90, size: 100, sessionId: 'other' },
      ],
    })
    expect(await runner.run(request({ engine: 'codex' }))).not.toHaveProperty('context')
  })
})

describe('orchestratorRunners', () => {
  it('uses Claw for Claude, ACP for ACP engines and refuses the rest', () => {
    const claude = new ClawOrchestrator(new FakeClaw(), 'unused')
    const runners = orchestratorRunners(claude)
    expect(runners('claude')).toBe(claude)
    expect(runners('codex')).toBeInstanceOf(AcpOrchestrator)
    expect(runners('codex')).toBe(runners('codex'))
    expect(() => runners('cursor')).toThrow('cannot orchestrate Moxy')
  })
})
