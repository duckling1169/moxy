// Uses the Agent Client Protocol TypeScript SDK: https://github.com/agentclientprotocol/typescript-sdk

import { createRequire } from 'node:module'

import { client, PROTOCOL_VERSION } from '@agentclientprotocol/sdk'
import type { ClientConnection, ClientContext, McpServer, StopReason } from '@agentclientprotocol/sdk'

import type { WorkerStep } from '../../../contracts/api.js'
import { engineSpec } from '../../../contracts/engines.js'
import type { Engine } from '../../../contracts/engines.js'
import { MOXY_MCP_NAME } from '../../../contracts/mcp.js'
import { pollUntil, settlesWithin, withTimeout } from '../../../shared/deadline.js'
import { errorText } from '../../../shared/errors.js'
import type { Adapter, AdapterSession, InterruptOptions, McpEndpoint, SessionOptions, SessionUpdate, TurnResult } from '../adapter.js'
import { configure, configureMode, openSession } from './session-setup.js'
import type { OpenedSession } from './session-setup.js'
import { ACP_COMMANDS, isAcpEngine, startAcpProcess } from './process.js'
import type { AcpCommand, AcpProcess, AcpProcessOptions } from './process.js'
import { splitReply } from './reply-phases.js'
import { CODEX_CLIENT_CAPABILITIES, sessionFailure, stopError } from './session-failure.js'
import { promptUsage } from './usage.js'
import { handleSessionUpdate } from './updates.js'
import type { ActivePrompt } from './updates.js'

const require = createRequire(import.meta.url)

const BRIDGE_AUTHORIZATION_ENV = 'MOXY_AUTHORIZATION'
const STOP_GRACE_MS = 3000

function mcpRemoteBridge(mcp: McpEndpoint): McpServer {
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

export type AcpAdapterOptions = AcpProcessOptions & {
  stopGraceMs?: number
  commandFor?: (engine: Engine) => AcpCommand
}

export class AcpAdapter implements Adapter {
  constructor(private readonly options: AcpAdapterOptions = {}) {}

  newSession(options: SessionOptions): Promise<AdapterSession> {
    return this.open(null, options)
  }

  loadSession(nativeSessionId: string, options: SessionOptions): Promise<AdapterSession> {
    return this.open(nativeSessionId, options)
  }

  private async open(nativeSessionId: string | null, options: SessionOptions): Promise<AdapterSession> {
    const command = this.commandFor(options.engine)
    const childProcess = startAcpProcess(command, options.cwd, this.options)
    let activePrompt: ActivePrompt | null = null
    let currentStep: WorkerStep | null = null
    let sessionId: string | null = null

    const app = client({ name: 'moxy' })
      .onNotification('session/update', ({ params }) => {
        if (!activePrompt || params.sessionId !== sessionId) return
        handleSessionUpdate(params.update, activePrompt, step => {
          currentStep = step
        })
      })
      .onRequest('session/request_permission', ({ params }) => {
        const allow =
          params.options.find(option => option.kind === 'allow_once') ?? params.options.find(option => option.kind === 'allow_always')
        return { outcome: allow ? { outcome: 'selected', optionId: allow.optionId } : { outcome: 'cancelled' } }
      })

    const connection = app.connect(childProcess.stream)
    try {
      const opened = await withTimeout(
        Promise.race([this.initializeSession(connection.agent, nativeSessionId, options), childProcess.failed('while opening session')]),
        options.timeoutMs,
        () => {
          throw new Error(`no reply within ${Math.round(options.timeoutMs / 60_000)} minutes`)
        },
      )
      sessionId = opened.sessionId
      return new AcpSession({
        sessionId: opened.sessionId,
        loaded: opened.loaded,
        takesSystemPrompt: opened.takesSystemPrompt,
        options,
        connection,
        childProcess,
        stopGraceMs: this.options.stopGraceMs ?? STOP_GRACE_MS,
        setActivePrompt: prompt => (activePrompt = prompt),
        getStep: () => currentStep,
      })
    } catch (error) {
      connection.close()
      childProcess.kill()
      throw error
    }
  }

  private commandFor(engine: Engine): AcpCommand {
    if (this.options.commandFor) return this.options.commandFor(engine)
    if (!isAcpEngine(engine)) throw new Error(`${engine} has no ACP command`)
    return ACP_COMMANDS[engine]()
  }

  private async initializeSession(
    peer: ClientContext,
    nativeSessionId: string | null,
    options: SessionOptions,
  ): Promise<OpenedSession & { takesSystemPrompt: boolean }> {
    const init = await peer.request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: options.engine === 'codex' ? CODEX_CLIENT_CAPABILITIES : {},
    })
    const mcpServers = options.mcp ? [moxyServer(options.mcp, init.agentCapabilities?.mcpCapabilities?.http === true)] : []
    const takesSystemPrompt = Boolean(init.agentCapabilities?.sessionCapabilities?.systemPrompt)
    const opened = await openSession(peer, options, {
      nativeSessionId,
      mcpServers,
      can: {
        load: init.agentCapabilities?.loadSession === true,
        systemPrompt: takesSystemPrompt,
      },
    })
    await configureMode(peer, opened, options.engine)
    await configure(peer, opened, options)
    return { ...opened, takesSystemPrompt }
  }
}

type AcpSessionInit = {
  sessionId: string
  loaded: boolean
  takesSystemPrompt: boolean
  options: SessionOptions
  connection: ClientConnection
  childProcess: AcpProcess
  stopGraceMs: number
  setActivePrompt: (prompt: ActivePrompt | null) => void
  getStep: () => WorkerStep | null
}

class AcpSession implements AdapterSession {
  readonly id: string
  readonly loaded: boolean
  private prompted = false
  private closed = false
  private inFlight: Promise<unknown> | null = null
  private active: ActivePrompt | null = null

  constructor(private readonly state: AcpSessionInit) {
    this.id = state.sessionId
    this.loaded = state.loaded
  }

  async prompt(text: string, onUpdate?: (update: SessionUpdate) => void): Promise<TurnResult> {
    const active: ActivePrompt = {
      output: '',
      messages: [],
      calls: new Map(),
      ...(onUpdate ? { onUpdate } : {}),
    }
    const process = this.state.childProcess
    process.takeStderr()
    function diagnostics(stopReason: StopReason | null, warnings: string[], failed: boolean) {
      const stderr = process.takeStderr()
      if (failed && stderr) warnings.push(stderr)
      return { stopReason, toolSteps: [...active.calls.values()].slice(-50), toolStepCount: active.calls.size, warnings }
    }
    this.state.setActivePrompt(active)
    this.active = active
    const message =
      this.prompted || this.state.takesSystemPrompt || this.loaded || !this.state.options.systemPrompt
        ? text
        : `${this.state.options.systemPrompt}\n\n${text}`
    this.prompted = true
    const turn = this.state.connection.agent.request('session/prompt', {
      sessionId: this.id,
      prompt: [{ type: 'text', text: message }],
    })
    this.inFlight = turn.catch(() => undefined)
    try {
      const response = await withTimeout(
        Promise.race([turn, this.state.childProcess.failed('during the turn')]),
        this.state.options.timeoutMs,
        () => {
          throw new Error(`no reply within ${Math.round(this.state.options.timeoutMs / 60_000)} minutes`)
        },
      )
      const failure = sessionFailure(response._meta)
      const error = stopError(response.stopReason) ?? (failure?.severity === 'error' ? failure.title : null)
      const warnings = failure ? [failure.severity.slice(0, 40) + ': ' + failure.title.slice(0, 300)] : []
      const reply =
        this.state.options.structuredReply && !error ? splitReply(active.messages, active.output) : { output: active.output, progress: [] }
      const usage = promptUsage(response, this.state.options.engine)
      return {
        diagnostics: diagnostics(response.stopReason, warnings, error !== null),
        stopReason: response.stopReason,
        output: reply.output,
        ...(reply.progress.length ? { progress: reply.progress } : {}),
        error,
        nativeSessionId: this.id,
        ...(active.context ? { context: active.context } : {}),
        ...(usage ? { usage } : {}),
      }
    } catch (error) {
      return {
        diagnostics: diagnostics(null, [], true),
        stopReason: 'cancelled',
        output: active.output,
        error: errorText(error),
        nativeSessionId: this.id,
        ...(active.context ? { context: active.context } : {}),
      }
    } finally {
      this.inFlight = null
      this.active = null
      this.state.setActivePrompt(null)
    }
  }

  async cancel(): Promise<void> {
    if (this.closed) return
    try {
      const notify = this.state.connection.agent.notify('session/cancel', { sessionId: this.id }).catch(() => undefined)
      await settlesWithin(
        notify.then(() => this.inFlight),
        this.state.stopGraceMs,
      )
    } finally {
      await this.close()
    }
  }

  async interrupt({ stepWaitMs }: InterruptOptions): Promise<void> {
    const engine = engineSpec(this.state.options.engine).name
    const atBoundary = await pollUntil(() => !toolStepRunning(this.active), stepWaitMs)
    if (!atBoundary)
      throw new Error(`${engine} is still inside a tool step after ${Math.round(stepWaitMs / 1000)} s; it was not interrupted`)
    if (this.closed) return
    const settled = this.inFlight
      ? await this.state.connection.agent
          .notify('session/cancel', { sessionId: this.id })
          .catch(() => undefined)
          .then(() => settlesWithin(this.inFlight ?? Promise.resolve(), this.state.stopGraceMs))
      : true
    if (settled) return
    await this.close()
    throw new Error(`${engine} ignored the cancel request for ${this.state.stopGraceMs} ms; its session was closed`)
  }

  async latestStep(): Promise<WorkerStep | null> {
    return this.state.getStep()
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.state.connection.close()
    this.state.childProcess.kill()
  }
}

function toolStepRunning(active: ActivePrompt | null): boolean {
  return [...(active?.calls.values() ?? [])].some(call => call.status === 'pending' || call.status === 'in_progress')
}

function moxyServer(mcp: McpEndpoint, takesHttp: boolean): McpServer {
  if (takesHttp) {
    return { type: 'http', name: MOXY_MCP_NAME, url: mcp.url, headers: [{ name: 'Authorization', value: `Bearer ${mcp.token}` }] }
  }
  return mcpRemoteBridge(mcp)
}
