import { join } from 'node:path'

import { afterEach } from 'vitest'

import { listenOnLoopback, readJsonBody, sendJson } from '../../../shared/http.js'
import { temporaryHome } from '../../../testing/harness.js'
import { ORCHESTRATOR_DISALLOWED_TOOLS } from '../adapter.js'
import type { SessionOptions } from '../adapter.js'
import { ClawAdapter } from './adapter.js'
import { ClawClient } from './client.js'
import type { ClawEvent, ClawSendResult, ClawStatus, StartSessionOptions } from './client.js'

const TOKEN = 'test-claw-token'
export const SYSTEM_PROMPT = 'You are Moxy.'
export const mcp = { url: 'http://127.0.0.1:18797/mcp', token: 'secret' }

type MockClawState = {
  starts: StartSessionOptions[]
  sends: { name: string; message: string; effort?: string }[]
  stops: string[]
  sessions: Set<string>
  status: ClawStatus | Error
  events: Map<string, ClawEvent[]>
  historyFails: boolean
  nextSend: () => Promise<ClawSendResult> | ClawSendResult
}

const servers: { close: () => Promise<void> }[] = []

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close()))
})

export async function mockClawServer(settings?: () => Promise<string | undefined>) {
  const state: MockClawState = {
    starts: [],
    sends: [],
    stops: [],
    sessions: new Set(),
    status: {},
    events: new Map(),
    historyFails: false,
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
      if (state.historyFails) {
        sendJson(res, 500, { ok: false, error: 'history unavailable' })
        return
      }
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

export function sessionOptions(overrides: Partial<SessionOptions> = {}): SessionOptions {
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
