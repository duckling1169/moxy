import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { ORCHESTRATOR_BUILT_IN_TOOLS } from '../adapter.js'
import { LEARN_SESSION_PREFIX, ORCHESTRATOR_SESSION_PREFIX } from './adapter.js'
import type { ClawEvent, ClawSendResult } from './client.js'
import { mcp, mockClawServer, SYSTEM_PROMPT, sessionOptions } from './fake-claw-server.js'

function claudeEvent(time: string, message: unknown): ClawEvent {
  return { time, type: 'output', content: JSON.stringify(message) }
}

function assistantBlocks(...content: unknown[]) {
  return { type: 'assistant', message: { content } }
}

function resultBlocks(...content: unknown[]) {
  return { type: 'user', message: { content } }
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
      diagnostics: { stopReason: 'end_turn', toolStepCount: 0, toolSteps: [], warnings: [] },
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

  it('passes Claude settings to Claude sessions only', async () => {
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
    expect(await s2.prompt('Hi')).toMatchObject({ stopReason: 'end_turn', output: 'Done.', error: null, nativeSessionId: 'native-1' })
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

  it('reports only this turn’s Claude tool steps with titles and statuses', async () => {
    const { state, adapter } = await mockClawServer()
    const session = await adapter.newSession(sessionOptions({ mcp: undefined, sessionKey: 'moxy-w-steps' }))
    state.nextSend = () => {
      const time = new Date().toISOString()
      state.events.set('moxy-w-steps', [
        claudeEvent(
          '2020-01-01T00:00:00.000Z',
          assistantBlocks({ type: 'tool_use', id: 'old-1', name: 'Read', input: { file_path: join('/work', 'old.ts') } }),
        ),
        claudeEvent(
          time,
          assistantBlocks(
            { type: 'tool_use', id: 'read-1', name: 'Read', input: { file_path: join('/work', 'a.ts') } },
            { type: 'tool_use', id: 'bash-1', name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } },
          ),
        ),
        claudeEvent(time, resultBlocks({ type: 'tool_result', tool_use_id: 'read-1' })),
        claudeEvent(time, resultBlocks({ type: 'tool_result', tool_use_id: 'bash-1', is_error: true })),
        claudeEvent(time, assistantBlocks({ type: 'tool_use', id: 'grep-1', name: 'Grep', input: { pattern: 'TODO' } })),
      ])
      return { output: 'Done.', sessionId: 'native-1' }
    }
    const reply = await session.prompt('Hello')
    await session.close()

    expect(reply.diagnostics).toEqual({
      stopReason: 'end_turn',
      toolStepCount: 3,
      toolSteps: [
        { title: 'Reading a.ts', status: 'completed' },
        { title: 'Run the tests', status: 'failed' },
        { title: 'Searching for TODO', status: 'pending' },
      ],
      warnings: [],
    })
  })

  it('reports no tool steps for a turn without tools', async () => {
    const { state, adapter } = await mockClawServer()
    const session = await adapter.newSession(sessionOptions({ mcp: undefined, sessionKey: 'moxy-w-talk' }))
    state.nextSend = () => {
      state.events.set('moxy-w-talk', [claudeEvent(new Date().toISOString(), assistantBlocks({ type: 'text', text: 'Hi.' }))])
      return { output: 'Hi.', sessionId: 'native-1' }
    }
    expect((await session.prompt('Hello')).diagnostics).toEqual({
      stopReason: 'end_turn',
      toolStepCount: 0,
      toolSteps: [],
      warnings: [],
    })
    await session.close()
  })

  it('warns when a full history buffer may have cut off the start of this turn', async () => {
    const { state, adapter } = await mockClawServer()
    const session = await adapter.newSession(sessionOptions({ mcp: undefined, sessionKey: 'moxy-w-full' }))
    state.nextSend = () => {
      const time = new Date().toISOString()
      state.events.set(
        'moxy-w-full',
        Array.from({ length: 100 }, () => claudeEvent(time, assistantBlocks({ type: 'text', text: 'Working.' }))),
      )
      return { output: 'Done.', sessionId: 'native-1' }
    }
    expect((await session.prompt('Hello')).diagnostics).toMatchObject({
      toolStepCount: 0,
      warnings: [expect.stringContaining('last 100 events') as unknown],
    })
    await session.close()
  })

  it('does not warn about history while the buffer is not full', async () => {
    const { state, adapter } = await mockClawServer()
    const session = await adapter.newSession(sessionOptions({ mcp: undefined, sessionKey: 'moxy-w-short' }))
    state.nextSend = () => {
      const time = new Date().toISOString()
      state.events.set(
        'moxy-w-short',
        Array.from({ length: 99 }, () => claudeEvent(time, assistantBlocks({ type: 'text', text: 'Working.' }))),
      )
      return { output: 'Done.', sessionId: 'native-1' }
    }
    expect((await session.prompt('Hello')).diagnostics?.warnings).toEqual([])
    await session.close()
  })

  it('keeps tool steps of a failed turn and warns when history cannot be read', async () => {
    const { state, adapter } = await mockClawServer()
    const session = await adapter.newSession(sessionOptions({ mcp: undefined, sessionKey: 'moxy-w-crash' }))
    state.nextSend = () => {
      state.events.set('moxy-w-crash', [
        claudeEvent(
          new Date().toISOString(),
          assistantBlocks({ type: 'tool_use', id: 'bash-1', name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }),
        ),
      ])
      throw new Error('engine crashed')
    }
    expect(await session.prompt('Hello')).toMatchObject({
      error: expect.stringContaining('engine crashed') as unknown,
      diagnostics: { stopReason: null, toolStepCount: 1, toolSteps: [{ title: 'Run the tests', status: 'pending' }], warnings: [] },
    })

    state.historyFails = true
    expect(await session.prompt('Again')).toMatchObject({
      diagnostics: {
        stopReason: null,
        toolStepCount: 0,
        toolSteps: [],
        warnings: [expect.stringContaining('could not be read') as unknown],
      },
    })
    await session.close()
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
    expect(await pending).toMatchObject({
      stopReason: 'cancelled',
      error: 'stopped',
      diagnostics: { stopReason: 'cancelled', toolStepCount: 0 },
    })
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
