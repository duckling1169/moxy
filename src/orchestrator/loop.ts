import type { EngineLimits, OrchestratorTurn } from '../contracts/api.js'
import { engineSpec, isOrchestratorEngine } from '../contracts/engines.js'
import type { Engine } from '../contracts/engines.js'
import { MOXY_MCP_TOOLS } from '../contracts/mcp.js'
import { ORCHESTRATOR_DISALLOWED_TOOLS } from '../engines/adapters/adapter.js'
import type { AdapterSession, EngineAdapters, McpEndpoint, SessionOptions } from '../engines/adapters/adapter.js'
import { recoveryFor } from '../engines/recovery.js'
import { settlesWithin } from '../shared/deadline.js'
import { errorText } from '../shared/errors.js'
import type { Log } from '../shared/log.js'
import { renderInbox, withContext } from './inbox.js'
import type { ConversationStore, OrchestratorTurnEnding, ReceivedItem } from './store.js'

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
  instructions?: () => string
  limits?: () => EngineLimits[]
  available?: (engine: Engine) => boolean
}

export class OrchestratorLoop {
  private draining: Promise<void> | null = null
  private wakeAgain = false
  private closed = false
  private session: AdapterSession | null = null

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
    let ending: OrchestratorTurnEnding
    let message = ''
    let session: AdapterSession | null = null
    const recovery = (error: string | null) =>
      recoveryFor({
        engine: turn.engine,
        error,
        limits: this.options.limits?.() ?? [],
        available: this.options.available ?? (() => false),
      })
    try {
      const exhausted = recovery(null)
      if (exhausted) {
        const failed = this.options.conversation.endTurn(turn.id, {
          status: 'failed',
          output: null,
          error: exhausted.reason,
          recovery: exhausted,
          nativeSessionId: null,
        })
        this.options.onTurnEnded?.(failed)
        return
      }
      if (!isOrchestratorEngine(turn.engine)) throw new Error(`${engineSpec(turn.engine).name} cannot orchestrate Moxy`)
      const freshContext = this.options.seed?.(turn.id) ?? ''
      const instructions = this.options.instructions?.() ?? ''
      const systemPrompt = await this.options.systemPrompt(turn.engine)
      if (this.isClosed() || this.options.conversation.runningTurn()?.id !== turn.id) return
      const adapter = this.options.adapters.forEngine(turn.engine)
      const sessionOptions: SessionOptions = {
        engine: turn.engine,
        cwd: this.options.cwd,
        model: turn.model,
        effort: turn.effort,
        systemPrompt,
        mcp: this.options.mcp,
        allowedTools: [MOXY_MCP_TOOLS],
        disallowedTools: ORCHESTRATOR_DISALLOWED_TOOLS,
        sessionKey: String(turn.id),
        timeoutMs: this.options.timeoutMs,
      }
      session = nativeSessionId ? await adapter.loadSession(nativeSessionId, sessionOptions) : await adapter.newSession(sessionOptions)
      this.session = session
      if (this.isClosed() || this.options.conversation.runningTurn()?.id !== turn.id) return
      const prefix = [instructions, session.loaded ? '' : freshContext].filter(Boolean).join('\n\n')
      message = withContext(prefix, renderInbox(items))
      const reply = await session.prompt(message)
      ending = {
        status: reply.error ? 'failed' : 'completed',
        output: reply.output || null,
        error: reply.error,
        nativeSessionId: reply.nativeSessionId,
        recovery: reply.error ? recovery(reply.error) : null,
        context: reply.context,
        toolChars: reply.toolChars,
        inputChars: message.length,
      }
    } catch (error) {
      if (this.isClosed()) return
      ending = {
        status: 'failed',
        output: null,
        error: errorText(error),
        recovery: recovery(errorText(error)),
        nativeSessionId: null,
        inputChars: message.length,
      }
    } finally {
      this.session = null
      await session?.close().catch(() => undefined)
    }
    if (this.isClosed()) return
    const ended = this.options.conversation.endTurn(turn.id, ending)
    this.options.onTurnEnded?.(ended)
  }
}
