// Uses the Agent Client Protocol TypeScript SDK: https://github.com/agentclientprotocol/typescript-sdk

import { createRequire } from 'node:module'

import { client, PROTOCOL_VERSION } from '@agentclientprotocol/sdk'
import type { ClientContext, McpServer, SessionConfigOption, StopReason, SystemPrompt } from '@agentclientprotocol/sdk'

import { MOXY_MCP_NAME } from '../../../contracts/mcp.js'
import { settlesWithin, withTimeout } from '../../../shared/deadline.js'
import { errorText } from '../../../shared/errors.js'
import type { McpEndpoint, OrchestratorReply, OrchestratorRunner, OrchestratorTurnRequest } from '../runner.js'
import { startAcpProcess } from './process.js'
import type { AcpCommand, AcpProcessOptions } from './process.js'

const require = createRequire(import.meta.url)

const BRIDGE_AUTHORIZATION_ENV = 'MOXY_AUTHORIZATION'

export function mcpRemoteBridge(mcp: McpEndpoint): McpServer {
  return {
    name: MOXY_MCP_NAME,
    command: process.execPath,
    args: [
      require.resolve('mcp-remote/dist/proxy.js'),
      mcp.url,
      '--transport',
      'http-only',
      '--header',
      `Authorization:\${${BRIDGE_AUTHORIZATION_ENV}}`,
    ],
    env: [{ name: BRIDGE_AUTHORIZATION_ENV, value: `Bearer ${mcp.token}` }],
  }
}

export type AcpOrchestratorOptions = AcpProcessOptions & { stopGraceMs?: number }

type RunningTurn = { cancel: () => Promise<void>; kill: () => void; done: Promise<unknown> }

const STOP_GRACE_MS = 3000

export class AcpOrchestrator implements OrchestratorRunner {
  private running: RunningTurn | null = null

  constructor(
    private readonly command: AcpCommand,
    private readonly options: AcpOrchestratorOptions = {},
  ) {}

  async run(request: OrchestratorTurnRequest): Promise<OrchestratorReply> {
    const childProcess = startAcpProcess(this.command, request.cwd, this.options)
    const { kill } = childProcess

    let sessionId: string | null = null
    let output = ''
    let context: OrchestratorReply['context']
    const toolSizes = new Map<string, number>()
    let toolChars = 0
    let replying = false
    let startsNewParagraph = false
    const app = client({ name: 'moxy' })
      .onNotification('session/update', ({ params }) => {
        const update = params.update
        if (!replying || params.sessionId !== sessionId) return
        if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
          for (const field of ['rawInput', 'rawOutput', 'content'] as const) {
            if (update[field] === undefined) continue
            const key = `${update.toolCallId}:${field}`
            const size = JSON.stringify(update[field]).length
            const previous = toolSizes.get(key) ?? 0
            toolChars += Math.max(0, size - previous)
            toolSizes.set(key, Math.max(size, previous))
          }
        }
        if (update.sessionUpdate === 'usage_update') {
          if (Number.isFinite(update.used) && update.used >= 0 && Number.isFinite(update.size) && update.size > 0)
            context = { used: update.used, limit: update.size }
          return
        }
        if (update.sessionUpdate !== 'agent_message_chunk') {
          startsNewParagraph = output.length > 0
          return
        }
        if (update.content.type !== 'text') return
        output += (startsNewParagraph ? '\n\n' : '') + update.content.text
        startsNewParagraph = false
      })
      .onRequest('session/request_permission', ({ params }) => {
        const allow =
          params.options.find(option => option.kind === 'allow_once') ?? params.options.find(option => option.kind === 'allow_always')
        return { outcome: allow ? { outcome: 'selected', optionId: allow.optionId } : { outcome: 'cancelled' } }
      })

    let cancel: () => Promise<void> = async () => kill()
    const turn = app.connectWith(childProcess.stream, async peer => {
      const init = await peer.request('initialize', { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} })
      const server = moxyServer(request.mcp, init.agentCapabilities?.mcpCapabilities?.http === true)
      const takesSystemPrompt = Boolean(init.agentCapabilities?.sessionCapabilities?.systemPrompt)
      const opened = await openSession(peer, request, server, {
        load: init.agentCapabilities?.loadSession === true,
        systemPrompt: takesSystemPrompt,
      })
      sessionId = opened.sessionId
      cancel = async () => {
        await peer.notify('session/cancel', { sessionId: opened.sessionId }).catch(() => undefined)
      }
      await configure(peer, opened.sessionId, opened.configOptions, request)
      replying = true
      const message =
        request.nativeSessionId && !opened.loaded && request.freshContext
          ? `${request.freshContext}\n\n${request.message}`
          : request.message
      const text = takesSystemPrompt || opened.loaded ? message : `${request.systemPrompt}\n\n${message}`
      const response = await peer.request('session/prompt', { sessionId: opened.sessionId, prompt: [{ type: 'text', text }] })
      return response.stopReason
    })

    const running: RunningTurn = { cancel: () => cancel(), kill, done: turn.catch(() => undefined) }
    this.running = running
    try {
      const stopReason = await withTimeout(Promise.race([turn, childProcess.failed('during the turn')]), request.timeoutMs, () => {
        throw new Error(`no reply within ${Math.round(request.timeoutMs / 60_000)} minutes`)
      })
      return {
        output,
        error: stopError(stopReason),
        nativeSessionId: sessionId,
        ...(context ? { context } : {}),
        ...(toolChars ? { toolChars } : {}),
      }
    } catch (error) {
      return {
        output,
        error: errorText(error),
        nativeSessionId: sessionId,
        ...(context ? { context } : {}),
        ...(toolChars ? { toolChars } : {}),
      }
    } finally {
      if (this.running === running) this.running = null
      kill()
    }
  }

  async stop(): Promise<void> {
    const running = this.running
    if (!running) return
    try {
      await settlesWithin(
        running.cancel().then(() => running.done),
        this.options.stopGraceMs ?? STOP_GRACE_MS,
      )
    } finally {
      running.kill()
    }
  }
}

function moxyServer(mcp: McpEndpoint, takesHttp: boolean): McpServer {
  if (takesHttp) {
    return { type: 'http', name: MOXY_MCP_NAME, url: mcp.url, headers: [{ name: 'Authorization', value: `Bearer ${mcp.token}` }] }
  }
  return mcpRemoteBridge(mcp)
}

type OpenedSession = { sessionId: string; configOptions: SessionConfigOption[]; loaded: boolean }

async function openSession(
  peer: ClientContext,
  request: OrchestratorTurnRequest,
  server: McpServer,
  can: { load: boolean; systemPrompt: boolean },
): Promise<OpenedSession> {
  const systemPrompt: SystemPrompt | undefined = can.systemPrompt
    ? { mode: 'append', content: [{ type: 'text', text: request.systemPrompt }] }
    : undefined
  if (request.nativeSessionId && can.load) {
    const loaded = await peer
      .request('session/load', { sessionId: request.nativeSessionId, cwd: request.cwd, mcpServers: [server], systemPrompt })
      .catch(() => null)
    if (loaded) return { sessionId: request.nativeSessionId, configOptions: loaded.configOptions ?? [], loaded: true }
  }
  const created = await peer.request('session/new', { cwd: request.cwd, mcpServers: [server], systemPrompt })
  return { sessionId: created.sessionId, configOptions: created.configOptions ?? [], loaded: false }
}

async function configure(
  peer: ClientContext,
  sessionId: string,
  options: SessionConfigOption[],
  request: OrchestratorTurnRequest,
): Promise<void> {
  const choose = async (category: string, value: string | null) => {
    const option = options.find(candidate => candidate.category === category && candidate.type === 'select')
    if (!value || !option || option.type !== 'select' || option.currentValue === value) return
    const values = option.options.flatMap(choice => ('options' in choice ? choice.options : [choice])).map(choice => choice.value)
    if (!values.includes(value)) throw new Error(`${request.engine} has no ${category} "${value}"; it offers ${values.join(', ')}`)
    options = (await peer.request('session/set_config_option', { sessionId, configId: option.id, value })).configOptions
  }
  await choose('model', request.model)
  await choose('thought_level', request.effort)
}

function stopError(reason: StopReason): string | null {
  switch (reason) {
    case 'end_turn':
      return null
    case 'cancelled':
      return 'stopped'
    case 'refusal':
      return 'the model refused to continue'
    case 'max_tokens':
      return 'the reply reached its token limit'
    case 'max_turn_requests':
      return 'the turn reached its limit of model requests'
  }
}
