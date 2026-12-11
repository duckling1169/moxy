import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { listenOnLoopback, readJsonBody, sendJson } from '../../../shared/http.js'
import { temporaryHome } from '../../../testing/harness.js'
import { ORCHESTRATOR_BUILT_IN_TOOLS, ORCHESTRATOR_DISALLOWED_TOOLS } from '../adapter.js'
import type { SessionOptions } from '../adapter.js'
import { ClawAdapter, LEARN_SESSION_PREFIX, ORCHESTRATOR_SESSION_PREFIX } from './adapter.js'
import { ClawClient } from './client.js'
import type { ClawEvent, ClawSendResult, ClawStatus, StartSessionOptions } from './client.js'

const TOKEN = 'test-claw-token'
const SYSTEM_PROMPT = 'You are Moxy.'
const mcp = { url: 'http://127.0.0.1:18797/mcp', token: 'secret' }

type MockClawState = {
  starts: StartSessionOptions[]
  sends: { name: string; message: string; effort?: string }[]
  stops: string[]
  sessions: Set<string>
  status: ClawStatus | Error
  events: Map<string, ClawEvent[]>
  nextSend: () => Promise<ClawSendResult> | ClawSendResult
}

const servers: { close: () => Promise<void> }[] = []

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close()))
})

async function mockClawServer(settings?: () => Promise<string | undefined>) {
  const state: MockClawState = {
    starts: [],
    sends: [],
    stops: [],
    sessions: new Set(),
    status: {},
    events: new Map(),
    nextSend: () => ({ output: 'Done.', sessionId: 'native-1' }),
  }
  const server = await listenOnLoopback(0, async (req, res) => {
    if (req.headers.authorization !== `Bearer ${TOKEN}`) {
      sendJson(res, 401, { ok: false, error: 'unauthorized' })
      return
    }
    const body = (await readJsonBody(req)) as Record<string, unknown>
    if (req.url === '/session/start') {
      const start = body as unknown as StartSessionOptions
      state.starts.push(start)
      state.sessions.add(start.name)
      sendJson(res, 200, { ok: true, name: start.name, cwd: start.cwd, created: new Date().toISOString() })
      return
    }
    if (req.url === '/session/send') {
      state.sends.push({
        name: String(body.name),
        message: String(body.message),
        ...(typeof body.effort === 'string' ? { effort: body.effort } : {}),
      })
      try {
        const result = await state.nextSend()
        sendJson(res, 200, { ok: true, ...result })
      } catch (error) {
        sendJson(res, 500, { ok: false, error: (error as Error).message })
      }
      return
    }
    if (req.url === '/session/stop') {
      const name = String(body.name)
      state.stops.push(name)
      state.sessions.delete(name)
      sendJson(res, 200, { ok: true })
      return
    }
    if (req.url === '/session/list') {
      sendJson(res, 200, { ok: true, sessions: [...state.sessions].map(name => ({ name, cwd: '/work', created: '' })) })
      return
    }
    if (req.url === '/session/status') {
      if (state.status instanceof Error) {
        sendJson(res, 500, { ok: false, error: state.status.message })
        return
      }
      sendJson(res, 200, { ok: true, ...state.status })
      return
    }
    if (req.url === '/session/grep') {
      const name = String(body.name)
      sendJson(res, 200, { ok: true, matches: state.events.get(name) ?? [] })
      return
    }
    sendJson(res, 404, { ok: false, error: 'not found' })
  })
  servers.push(server)
  const configPath = join(await temporaryHome(), 'orchestrator-mcp.json')
  const client = new ClawClient(`http://127.0.0.1:${server.port}`, TOKEN)
  return { state, configPath, adapter: new ClawAdapter(client, configPath, { settings }) }
}

function sessionOptions(overrides: Partial<SessionOptions> = {}): SessionOptions {
  return {
    engine: 'claude',
    cwd: '/work',
    model: null,
    effort: null,
    systemPrompt: SYSTEM_PROMPT,
    mcp,
    allowedTools: ['mcp__moxy'],
    disallowedTools: ORCHESTRATOR_DISALLOWED_TOOLS,
    timeoutMs: 60_000,
    ...overrides,
  }
}

describe('ClawAdapter', () => {
  it('runs an orchestrator turn with MCP config, unique transport names and permission denial notes', async () => {
    const { state, configPath, adapter } = await mockClawServer()
    state.nextSend = () => ({ output: 'Hi.', sessionId: 'native-1', permissionDenials: [{ toolName: 'Bash' }] })
    const session = await adapter.loadSession(
      'native-0',
      sessionOptions({ model: 'opus', sessionKey: 'turn-1', builtInTools: ORCHESTRATOR_BUILT_IN_TOOLS }),
    )
    expect(session.loaded).toBe(true)
    const reply = await session.prompt('Hello')
    await session.close()

    expect(reply).toEqual({
      stopReason: 'end_turn',
      output: 'Hi.\n\n[moxy] 1 tool call(s) were denied: Bash',
      error: null,
      nativeSessionId: 'native-1',
    })
    expect(state.starts[0]).toMatchObject({
      name: expect.stringMatching(new RegExp(`^${ORCHESTRATOR_SESSION_PREFIX}turn-1-`)) as unknown,
      engine: 'claude',
      permissionMode: 'auto',
      model: 'opus',
      resumeSessionId: 'native-0',
      mcpConfig: configPath,
      allowedTools: ['mcp__moxy'],
      tools: ['Bash', 'Read', 'Edit', 'Write', 'Grep', 'Glob', 'ToolSearch', 'WebSearch', 'WebFetch'],
      disallowedTools: ['Agent', 'Task'],
      appendSystemPrompt: SYSTEM_PROMPT,
    })
    expect(JSON.parse(await readFile(configPath, 'utf8'))).toEqual({
      mcpServers: { moxy: { type: 'http', url: mcp.url, headers: { Authorization: 'Bearer secret' } } },
    })
    expect(state.stops).toEqual([state.starts[0]?.name])
  })

  it('passes plugin-off settings to Claude sessions only', async () => {
    const settings = vi.fn(() => Promise.resolve('{"enabledPlugins":{"a@x":false}}'))
    const { state, adapter } = await mockClawServer(settings)
    await (await adapter.newSession(sessionOptions({ mcp: undefined, sessionKey: 'moxy-w-claude' }))).close()
    expect(state.starts.at(-1)?.settings).toBe('{"enabledPlugins":{"a@x":false}}')
    await expect(adapter.newSession(sessionOptions({ engine: 'codex', mcp: undefined }))).rejects.toThrow()
    expect(settings).toHaveBeenCalledTimes(1)
  })

  it('gives auto permissions to Claude and refuses non-Claw engines', async () => {
    const { state, adapter } = await mockClawServer()
    const session = await adapter.newSession(sessionOptions({ engine: 'claude', mcp: undefined, sessionKey: 'moxy-w-claude' }))
    await session.close()
    const start = state.starts.at(-1)
    if (!start) throw new Error('Expected start call')
    expect(start.name).toBe('moxy-w-claude')
    expect(start).not.toHaveProperty('tools')
    expect(start.engine).toBe('claude')
    expect(start.permissionMode).toBe('auto')
    await expect(adapter.newSession(sessionOptions({ engine: 'codex', mcp: undefined }))).rejects.toThrow(
      'Codex does not use the Claw adapter',
    )
  })

  it('reads valid context occupancy and ignores invalid or failing status responses', async () => {
    const { state, adapter } = await mockClawServer()
    state.status = { stats: { contextPercent: 86 } }
    const s1 = await adapter.newSession(sessionOptions())
    expect(await s1.prompt('Hi')).toMatchObject({ context: { used: 86, limit: 100 } })
    await s1.close()

    for (const bad of [undefined, 0, -1, 101]) {
      state.status = { stats: { contextPercent: bad } }
      const session = await adapter.newSession(sessionOptions())
      expect(await session.prompt('Hi')).not.toHaveProperty('context')
      await session.close()
    }

    state.status = new Error('status unavailable')
    const s2 = await adapter.newSession(sessionOptions())
    expect(await s2.prompt('Hi')).toEqual({ stopReason: 'end_turn', output: 'Done.', error: null, nativeSessionId: 'native-1' })
    await s2.close()
  })

  it('reports latest worker step from session history and reconciles sessions by prefix', async () => {
    const { state, adapter } = await mockClawServer()
    const session = await adapter.newSession(sessionOptions({ mcp: undefined, sessionKey: 'moxy-w-abc' }))
    const edit = {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: join('/work', 'notes.md') } }] },
    }
    state.events.set('moxy-w-abc', [{ time: '2026-11-19T10:00:00.000Z', type: 'output', content: JSON.stringify(edit) }])
    expect(await session.latestStep?.()).toEqual({ text: 'Editing notes.md', at: '2026-11-19T10:00:00.000Z' })

    state.sessions.add('moxy-w-orphan')
    state.sessions.add('other-session')
    const reconciled = await adapter.reconcileSessions('moxy-w-')
    expect(reconciled.sort()).toEqual(['moxy-w-abc', 'moxy-w-orphan'])
    expect([...state.sessions]).toEqual(['other-session'])
  })

  it('returns server failures as TurnResult errors and cancels an in-flight turn', async () => {
    const { state, adapter } = await mockClawServer()
    state.nextSend = () => {
      throw new Error('engine crashed')
    }
    const s1 = await adapter.newSession(sessionOptions())
    expect(await s1.prompt('Hello')).toMatchObject({ output: '', error: expect.stringContaining('engine crashed') as unknown })
    await s1.close()

    const gate = Promise.withResolvers<ClawSendResult>()
    state.nextSend = () => gate.promise
    const s2 = await adapter.newSession(sessionOptions({ sessionKey: 'turn-2' }))
    const pending = s2.prompt('Slow')
    await expect.poll(() => state.sends.length).toBe(2)
    await s2.cancel()
    gate.resolve({ output: '', error: 'stopped' })
    expect(await pending).toMatchObject({ stopReason: 'cancelled', error: 'stopped' })
  })

  it('isolates Learn sessions with moxy-learn- prefix and a separate learn-mcp.json without clobbering orchestrator-mcp.json', async () => {
    const { state, configPath, adapter } = await mockClawServer()
    const learnConfigPath = join(configPath, '..', 'learn-mcp.json')
    const learnMcp = { url: 'http://127.0.0.1:18797/mcp/learn/topic/science', token: 'learn-secret' }

    const orchSession = await adapter.newSession(sessionOptions({ sessionKey: '1' }))
    const learnSession = await adapter.newSession(
      sessionOptions({
        mcp: learnMcp,
        sessionKey: `${LEARN_SESSION_PREFIX}7`,
        allowedTools: ['mcp__moxy', 'WebSearch', 'WebFetch', 'Read'],
      }),
    )
    await orchSession.close()
    await learnSession.close()

    expect(state.starts[0]?.name).toMatch(new RegExp(`^${ORCHESTRATOR_SESSION_PREFIX}1-`))
    expect(state.starts[0]?.mcpConfig).toBe(configPath)
    expect(state.starts[1]?.name).toMatch(new RegExp(`^${LEARN_SESSION_PREFIX}7-`))
    expect(state.starts[1]?.mcpConfig).toBe(learnConfigPath)

    expect(JSON.parse(await readFile(configPath, 'utf8'))).toEqual({
      mcpServers: { moxy: { type: 'http', url: mcp.url, headers: { Authorization: 'Bearer secret' } } },
    })
    expect(JSON.parse(await readFile(learnConfigPath, 'utf8'))).toEqual({
      mcpServers: { moxy: { type: 'http', url: learnMcp.url, headers: { Authorization: 'Bearer learn-secret' } } },
    })
  })
})
