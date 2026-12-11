import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'

import type { TurnDiagnostics, WorkerStep } from '../../../contracts/api.js'
import { engineSpec } from '../../../contracts/engines.js'
import type { Engine } from '../../../contracts/engines.js'
import { MOXY_MCP_NAME } from '../../../contracts/mcp.js'
import { pollUntil } from '../../../shared/deadline.js'
import { errorText } from '../../../shared/errors.js'
import { writeFileAtomic } from '../../../shared/files.js'
import type { Adapter, AdapterSession, InterruptOptions, McpEndpoint, SessionOptions, SessionUpdate, TurnResult } from '../adapter.js'
import { latestStep, toolStepOpen, toolSteps } from './activity.js'
import { HISTORY_LIMIT, replyText } from './client.js'
import type { ClawEngine, ClawEvent, ClawSessions } from './client.js'

export const ORCHESTRATOR_SESSION_PREFIX = 'moxy-orchestrator-'
export const LEARN_SESSION_PREFIX = 'moxy-learn-'
const WORKER_SESSION_PREFIX = 'moxy-w-'

const CLAW_ENGINES: Partial<Record<Engine, ClawEngine>> = {
  claude: 'claude',
}

export class ClawAdapter implements Adapter {
  private readonly learnMcpConfigPath: string

  private readonly settings: () => Promise<string | undefined>

  constructor(
    private readonly claw: ClawSessions,
    private readonly mcpConfigPath: string,
    extras: { learnMcpConfigPath?: string; settings?: () => Promise<string | undefined> } = {},
  ) {
    this.learnMcpConfigPath = extras.learnMcpConfigPath ?? join(dirname(mcpConfigPath), 'learn-mcp.json')
    this.settings = extras.settings ?? (() => Promise.resolve(undefined))
  }

  newSession(options: SessionOptions): Promise<AdapterSession> {
    return this.open(null, options)
  }

  loadSession(nativeSessionId: string, options: SessionOptions): Promise<AdapterSession> {
    return this.open(nativeSessionId, options)
  }

  async latestStep(sessionKey: string, cwd: string): Promise<WorkerStep | null> {
    return this.claw.history(sessionKey).then(
      events => latestStep(events, cwd),
      () => null,
    )
  }

  async reconcileSessions(prefix: string): Promise<string[]> {
    const names = (await this.claw.listSessions()).map(session => session.name).filter(name => name.startsWith(prefix))
    await Promise.all(names.map(name => this.claw.stopSession(name).catch(() => undefined)))
    return names
  }

  private async open(nativeSessionId: string | null, options: SessionOptions): Promise<AdapterSession> {
    const spec = engineSpec(options.engine)
    const clawEngine = CLAW_ENGINES[options.engine]
    if (!clawEngine) throw new Error(`${spec.name} does not use the Claw adapter`)
    const isLearn = isLearnMcp(options.mcp) || Boolean(options.sessionKey?.startsWith(LEARN_SESSION_PREFIX))
    const name = sessionNameFor(options.sessionKey, isLearn)
    const configPath = isLearn ? this.learnMcpConfigPath : this.mcpConfigPath
    if (options.mcp) await writeFileAtomic(configPath, mcpConfig(options.mcp), 0o600)
    const settings = await this.settings()
    await this.claw.startSession({
      name,
      cwd: options.cwd,
      engine: clawEngine,
      ...(spec.permissions === 'auto' ? { permissionMode: 'auto' as const } : {}),
      ...(options.model ? { model: options.model } : {}),
      ...(options.effort ? { effort: options.effort } : {}),
      ...(nativeSessionId ? { resumeSessionId: nativeSessionId } : {}),
      ...(options.mcp ? { mcpConfig: configPath } : {}),
      ...(options.allowedTools?.length ? { allowedTools: [...options.allowedTools] } : {}),
      ...(options.builtInTools ? { tools: [...options.builtInTools] } : {}),
      ...(options.disallowedTools?.length ? { disallowedTools: [...options.disallowedTools] } : {}),
      ...(options.systemPrompt ? { appendSystemPrompt: options.systemPrompt } : {}),
      ...(settings ? { settings } : {}),
    })
    return new ClawAdapterSession(this.claw, { name, options, nativeSessionId })
  }
}

class ClawAdapterSession implements AdapterSession {
  id: string | null
  readonly loaded: boolean
  private readonly name: string
  private readonly options: SessionOptions
  private cancelled = false
  private closed = false

  constructor(
    private readonly claw: ClawSessions,
    { name, options, nativeSessionId }: { name: string; options: SessionOptions; nativeSessionId: string | null },
  ) {
    this.name = name
    this.options = options
    this.id = nativeSessionId
    this.loaded = nativeSessionId !== null
  }

  private isCancelled(): boolean {
    return this.cancelled
  }

  async prompt(text: string, onUpdate?: (update: SessionUpdate) => void): Promise<TurnResult> {
    const since = Date.now()
    const reply = await this.exchange(text, onUpdate)
    return { ...reply, diagnostics: await this.diagnostics(reply, since) }
  }

  private async diagnostics(reply: TurnResult, since: number): Promise<TurnDiagnostics> {
    const events = await this.claw.history(this.name).catch(() => null)
    const steps = toolSteps(
      (events ?? []).filter(event => Date.parse(event.time) >= since),
      this.options.cwd,
    )
    return {
      stopReason: reply.stopReason === 'end_turn' && reply.error ? null : reply.stopReason,
      toolSteps: steps.slice(-50),
      toolStepCount: steps.length,
      warnings: historyWarnings(events, since),
    }
  }

  private async exchange(text: string, onUpdate?: (update: SessionUpdate) => void): Promise<TurnResult> {
    if (this.isCancelled()) return { stopReason: 'cancelled', output: '', error: 'stopped', nativeSessionId: null }
    try {
      const sent = await this.claw.sendMessage(this.name, text, {
        timeoutMs: this.options.timeoutMs,
        ...(this.options.effort ? { effort: this.options.effort } : {}),
      })
      const status = await this.claw.status(this.name).catch(() => null)
      const percent = status?.stats?.contextPercent
      const context =
        typeof percent === 'number' && Number.isFinite(percent) && percent > 0 && percent <= 100 ? { used: percent, limit: 100 } : undefined
      const output = replyText(sent)
      this.id = sent.sessionId ?? this.id
      if (output) onUpdate?.({ kind: 'text', text: output })
      if (context) onUpdate?.({ kind: 'usage', usage: context })
      const cancelled = this.isCancelled()
      return {
        stopReason: cancelled ? 'cancelled' : 'end_turn',
        output,
        error: cancelled ? 'stopped' : (sent.error ?? null),
        nativeSessionId: sent.sessionId ?? null,
        ...(context ? { context } : {}),
      }
    } catch (error) {
      const cancelled = this.isCancelled()
      return {
        stopReason: cancelled ? 'cancelled' : 'end_turn',
        output: '',
        error: cancelled ? 'stopped' : errorText(error),
        nativeSessionId: null,
      }
    }
  }

  async cancel(): Promise<void> {
    this.cancelled = true
    await this.close()
  }

  async interrupt({ stepWaitMs }: InterruptOptions): Promise<void> {
    const atBoundary = await pollUntil(async () => !(await this.claw.history(this.name).then(toolStepOpen)), stepWaitMs, 250).catch(
      (error: unknown) => {
        throw new Error(`Claude could not be checked for a finished tool step, so it was not interrupted: ${errorText(error)}`)
      },
    )
    if (!atBoundary) throw new Error(`Claude is still inside a tool step after ${Math.round(stepWaitMs / 1000)} s; it was not interrupted`)
    await this.cancel()
  }

  async latestStep(): Promise<WorkerStep | null> {
    return this.claw.history(this.name).then(
      events => latestStep(events, this.options.cwd),
      () => null,
    )
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    await this.claw.stopSession(this.name).catch(() => undefined)
  }
}

function historyWarnings(events: ClawEvent[] | null, since: number): string[] {
  if (!events) return ['Tool steps could not be read from the Claude session history']
  const oldest = events[0]
  const cut = events.length >= HISTORY_LIMIT && oldest !== undefined && Date.parse(oldest.time) >= since
  return cut ? [`Claude session history holds only the last ${HISTORY_LIMIT} events; tool steps for this turn may be undercounted`] : []
}

function sessionNameFor(sessionKey?: string, isLearn = false): string {
  if (sessionKey?.startsWith(WORKER_SESSION_PREFIX)) return sessionKey
  const prefix = isLearn || sessionKey?.startsWith(LEARN_SESSION_PREFIX) ? LEARN_SESSION_PREFIX : ORCHESTRATOR_SESSION_PREFIX
  const raw = sessionKey?.startsWith(prefix) ? sessionKey.slice(prefix.length) : sessionKey
  const key = raw?.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
  return `${prefix}${key ? `${key}-` : ''}${randomUUID()}`
}

function isLearnMcp(mcp?: McpEndpoint): boolean {
  if (!mcp) return false
  try {
    const { pathname } = new URL(mcp.url)
    return pathname === '/mcp/learn' || pathname.startsWith('/mcp/learn/')
  } catch {
    return mcp.url.includes('/mcp/learn')
  }
}

function mcpConfig(mcp: McpEndpoint): string {
  return JSON.stringify({
    mcpServers: { [MOXY_MCP_NAME]: { type: 'http', url: mcp.url, headers: { Authorization: `Bearer ${mcp.token}` } } },
  })
}
