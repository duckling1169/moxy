import { randomUUID } from 'node:crypto'

import type { WorkerStep } from '../../../contracts/api.js'
import { engineSpec } from '../../../contracts/engines.js'
import type { Engine } from '../../../contracts/engines.js'
import { MOXY_MCP_NAME } from '../../../contracts/mcp.js'
import { errorText } from '../../../shared/errors.js'
import { writeFileAtomic } from '../../../shared/files.js'
import type { Adapter, AdapterSession, McpEndpoint, SessionOptions, SessionUpdate, TurnResult } from '../adapter.js'
import { latestStep } from './activity.js'
import { replyText } from './client.js'
import type { ClawEngine, ClawSessions } from './client.js'

export const ORCHESTRATOR_SESSION_PREFIX = 'moxy-orchestrator-'
const WORKER_SESSION_PREFIX = 'moxy-w-'

const CLAW_ENGINES: Partial<Record<Engine, ClawEngine>> = {
  claude: 'claude',
  cursor: 'cursor',
  grok: 'grok',
  opencode: 'opencode',
}

export class ClawAdapter implements Adapter {
  constructor(
    private readonly claw: ClawSessions,
    private readonly mcpConfigPath: string,
  ) {}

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
    const name = sessionNameFor(options.sessionKey)
    if (options.mcp) await writeFileAtomic(this.mcpConfigPath, mcpConfig(options.mcp), 0o600)
    await this.claw.startSession({
      name,
      cwd: options.cwd,
      engine: clawEngine,
      ...(spec.permissions === 'auto' ? { permissionMode: 'auto' as const } : {}),
      ...(options.model ? { model: options.model } : {}),
      ...(options.effort ? { effort: options.effort } : {}),
      ...(nativeSessionId ? { resumeSessionId: nativeSessionId } : {}),
      ...(options.mcp ? { mcpConfig: this.mcpConfigPath } : {}),
      ...(options.allowedTools?.length ? { allowedTools: [...options.allowedTools] } : {}),
      ...(options.disallowedTools?.length ? { disallowedTools: [...options.disallowedTools] } : {}),
      ...(options.systemPrompt ? { appendSystemPrompt: options.systemPrompt } : {}),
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

function sessionNameFor(sessionKey?: string): string {
  if (sessionKey?.startsWith(WORKER_SESSION_PREFIX)) return sessionKey
  const key = sessionKey?.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
  return `${ORCHESTRATOR_SESSION_PREFIX}${key ? `${key}-` : ''}${randomUUID()}`
}

function mcpConfig(mcp: McpEndpoint): string {
  return JSON.stringify({
    mcpServers: { [MOXY_MCP_NAME]: { type: 'http', url: mcp.url, headers: { Authorization: `Bearer ${mcp.token}` } } },
  })
}
