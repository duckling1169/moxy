import type { EngineLimits, OrchestratorTurn, Recovery } from '../contracts/api.js'
import { engineSpec, isOrchestratorEngine } from '../contracts/engines.js'
import type { Engine } from '../contracts/engines.js'
import { MOXY_MCP_TOOLS } from '../contracts/mcp.js'
import { ORCHESTRATOR_BUILT_IN_TOOLS, ORCHESTRATOR_DISALLOWED_TOOLS } from '../engines/adapters/adapter.js'
import type { AdapterSession, EngineAdapters, McpEndpoint, SessionOptions, TurnResult } from '../engines/adapters/adapter.js'
import { FREE_LIMIT_ENGINES } from '../engines/limits/service.js'
import { recoveryFor } from '../engines/recovery.js'
import { now } from '../shared/clock.js'
import { settlesWithin } from '../shared/deadline.js'
import { errorText } from '../shared/errors.js'
import type { Log } from '../shared/log.js'
import type { MeasuredContext, UsageRecorder } from '../usage/recorder.js'
import { failoverNote, interruptedHandoff, limitText } from './failover.js'
import { renderInbox, withContext } from './inbox.js'
import type { ConversationStore, OrchestratorTurnEnding, ReceivedItem } from './store.js'
import { orchestratorSession } from './rotation-events.js'

const CLOSE_TIMEOUT_MS = 5000

export type OrchestratorLoopOptions = {
  conversation: ConversationStore
  adapters: Pick<EngineAdapters, 'forEngine'>
  mcp: McpEndpoint
  cwd: string
  systemPrompt: (engine: Engine) => Promise<string>
  timeoutMs: number
  log: Log
  onTurnEnded?: (turn: OrchestratorTurn) => void
  seed?: (turnId: number) => string
  limits?: () => EngineLimits[]
  available?: (engine: Engine) => boolean
  usage?: UsageRecorder
}

export class OrchestratorLoop {
  private draining: Promise<void> | null = null
  private wakeAgain = false
  private closed = false
  private session: AdapterSession | null = null
  private readonly tried = new Set<Engine>()
  private handoff = ''

  constructor(private readonly options: OrchestratorLoopOptions) {}

  private isClosed(): boolean {
    return this.closed
  }

  wake(): void {
    if (this.closed) return
    if (this.draining) {
      this.wakeAgain = true
      return
    }
    this.draining = this.drain()
      .catch((error: unknown) => this.options.log(`orchestrator loop failed: ${errorText(error)}`))
      .finally(() => {
        this.draining = null
        if (this.wakeAgain) {
          this.wakeAgain = false
          this.wake()
        }
      })
  }

  stop(): Promise<boolean> {
    return this.halt(this.options.conversation.stopRunningTurn('Stopped by the user'))
  }

  sendNow(): Promise<boolean> {
    return this.halt(this.options.conversation.interruptRunningTurn('Stopped so Moxy could read the newer messages'))
  }

  async idle(): Promise<void> {
    while (this.draining) await this.draining
  }

  async close(): Promise<void> {
    this.closed = true
    const interrupted = this.options.conversation.interruptRunningTurn('Moxy stopped during this turn')
    if (interrupted) this.options.onTurnEnded?.(interrupted)
    const settling = Promise.resolve()
      .then(() => this.session?.cancel())
      .then(() => this.idle())
    if (!(await settlesWithin(settling, CLOSE_TIMEOUT_MS))) this.options.log(`orchestrator loop did not stop within ${CLOSE_TIMEOUT_MS} ms`)
  }

  private async halt(turn: OrchestratorTurn | null): Promise<boolean> {
    if (!turn) return false
    await this.session?.cancel()
    return true
  }

  private async drain(): Promise<void> {
    while (!this.closed) {
      const begun = this.options.conversation.beginTurn()
      if (!begun) return
      await this.runTurn(begun.turn, begun.items, begun.nativeSessionId)
    }
  }

  private async runTurn(turn: OrchestratorTurn, items: ReceivedItem[], nativeSessionId: string | null): Promise<void> {
    const attempt = await this.attempt(turn, items, nativeSessionId)
    if (!attempt || this.isClosed()) {
      this.forgetFailover()
      return
    }
    const { ending, prompted } = attempt
    if (ending.status === 'failed' && ending.recovery && this.failOver(turn, ending.recovery, prompted)) return
    this.forgetFailover()
    const ended = this.options.conversation.endTurn(turn.id, ending)
    this.options.onTurnEnded?.(ended)
  }

  private forgetFailover(): void {
    this.tried.clear()
    this.handoff = ''
  }

  private failOver(turn: OrchestratorTurn, recovery: Recovery, prompted: boolean): boolean {
    const choice = recovery.suggested
    if (!choice) return false
    const switched = this.options.conversation.failOver(turn.id, choice, failoverNote(recovery, choice.engine))
    if (!switched) return false
    this.tried.add(turn.engine)
    this.handoff = prompted ? interruptedHandoff(turn.engine) : ''
    this.options.log(`orchestrator turn ${turn.id} switched from ${turn.engine} to ${choice.engine}: ${recovery.reason}`)
    this.options.onTurnEnded?.(switched)
    return true
  }

  private async recordUsage(turn: OrchestratorTurn, reply: TurnResult, loaded: boolean): Promise<MeasuredContext | undefined> {
    const recorded = await this.options.usage?.record(
      {
        role: 'orchestrator',
        sessionId: orchestratorSession(this.options.conversation.turnEpoch(turn.id) ?? 0),
        sessionState: loaded ? 'resumed' : 'fresh',
        workerId: null,
        turn: turn.id,
        engine: turn.engine,
        model: turn.model,
        effort: turn.effort,
        cwd: this.options.cwd,
        startedAt: turn.startedAt,
        endedAt: now(),
      },
      reply,
    )
    for (const warning of recorded?.warnings ?? []) this.options.log(`orchestrator turn ${turn.id}: ${warning}`)
    return recorded?.measured
  }

  private noteResume(turnId: number, nativeSessionId: string | null, session: AdapterSession): void {
    if (nativeSessionId && !session.loaded) this.options.conversation.resumeFallback(turnId)
  }

  private async attempt(
    turn: OrchestratorTurn,
    items: ReceivedItem[],
    nativeSessionId: string | null,
  ): Promise<{ ending: OrchestratorTurnEnding; prompted: boolean } | null> {
    let prompted = false
    let session: AdapterSession | null = null
    const recovery = (error: string | null) =>
      recoveryFor({
        engine: turn.engine,
        error,
        limits: this.options.limits?.() ?? [],
        available: this.options.available ?? (() => false),
        exclude: [...this.tried],
      })
    try {
      const exhausted = FREE_LIMIT_ENGINES.some(engine => engine === turn.engine) ? recovery(null) : null
      if (exhausted) {
        return {
          ending: { status: 'failed', output: null, error: exhausted.reason, recovery: exhausted, nativeSessionId: null },
          prompted,
        }
      }
      if (!isOrchestratorEngine(turn.engine)) throw new Error(`${engineSpec(turn.engine).name} cannot orchestrate Moxy`)
      const freshContext = this.options.seed?.(turn.id) ?? ''
      const systemPrompt = await this.options.systemPrompt(turn.engine)
      if (this.isClosed() || this.options.conversation.runningTurn()?.id !== turn.id) return null
      const adapter = this.options.adapters.forEngine(turn.engine)
      const sessionOptions: SessionOptions = {
        engine: turn.engine,
        cwd: this.options.cwd,
        model: turn.model,
        effort: turn.effort,
        systemPrompt,
        mcp: this.options.mcp,
        allowedTools: [MOXY_MCP_TOOLS],
        ...(turn.engine === 'claude' ? { builtInTools: ORCHESTRATOR_BUILT_IN_TOOLS } : {}),
        disallowedTools: ORCHESTRATOR_DISALLOWED_TOOLS,
        structuredReply: true,
        sessionKey: String(turn.id),
        timeoutMs: this.options.timeoutMs,
      }
      session = nativeSessionId ? await adapter.loadSession(nativeSessionId, sessionOptions) : await adapter.newSession(sessionOptions)
      this.session = session
      if (this.isClosed() || this.options.conversation.runningTurn()?.id !== turn.id) return null
      this.noteResume(turn.id, nativeSessionId, session)
      const prefix = [session.loaded ? '' : freshContext, this.handoff].filter(Boolean).join('\n\n')
      prompted = true
      const reply = await session.prompt(withContext(prefix, renderInbox(items)), update => {
        if (update.kind === 'text') this.options.conversation.appendOutput(turn.id, update.text)
      })
      const measured = await this.recordUsage(turn, reply, session.loaded)
      const limited = reply.error ? limitText(reply.error, reply.output) : null
      return {
        ending: {
          status: reply.error ? 'failed' : 'completed',
          progress: reply.progress,
          output: reply.output || null,
          error: reply.error,
          nativeSessionId: reply.nativeSessionId,
          recovery: limited ? recovery(limited) : null,
          context: reply.context,
          measured,
        },
        prompted,
      }
    } catch (error) {
      if (this.isClosed()) return null
      const text = errorText(error)
      return {
        ending: { status: 'failed', output: null, error: text, recovery: recovery(text), nativeSessionId: null },
        prompted,
      }
    } finally {
      this.session = null
      await session?.close().catch(() => undefined)
    }
  }
}
