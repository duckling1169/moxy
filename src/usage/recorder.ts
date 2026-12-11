import type { Engine } from '../contracts/engines.js'
import type { TokenUsage, UsageRole } from '../contracts/usage.js'
import { errorText } from '../shared/errors.js'
import { mergeUsage } from './merge.js'
import { sessionLogUsage } from './session-log.js'
import type { LogUsage } from './sum.js'
import type { UsageStore } from './store.js'

export type UsedTurn = {
  sessionId?: string | null
  sessionState?: 'fresh' | 'resumed' | 'unknown'
  resumeAttempted?: boolean
  role: UsageRole
  workerId: string | null
  turn: number
  engine: Engine
  model: string | null
  effort: string | null
  cwd: string
  startedAt: string
  endedAt: string
}

export type UsedReply = {
  nativeSessionId: string | null
  usage?: TokenUsage
  context?: { used: number; limit: number }
}

export type MeasuredContext = { first: number | null; last: number | null }

export type RecordedUsage = { warnings: string[]; measured: MeasuredContext }

const LOG_SETTLE_MS = 2000
const UNMEASURED: MeasuredContext = { first: null, last: null }

const withinWindow = (value: number | null | undefined, size: number | null): number | null =>
  typeof value === 'number' && value > 0 && (size === null || value <= size) ? value : null

function measuredContext(engine: Engine, usage: LogUsage | null | undefined, reported: UsedReply['context']): MeasuredContext {
  if (engine === 'agy') {
    const occupied = withinWindow(reported?.used, reported?.limit ?? null)
    return { first: occupied, last: occupied }
  }
  if (!usage) return UNMEASURED
  return { first: withinWindow(usage.firstContext, usage.contextSize), last: withinWindow(usage.contextUsed, usage.contextSize) }
}

export class UsageRecorder {
  constructor(
    private readonly store: UsageStore,
    private readonly home?: string,
  ) {}

  async record(turn: UsedTurn, reply: UsedReply): Promise<RecordedUsage> {
    try {
      const log = reply.nativeSessionId
        ? await sessionLogUsage({
            engine: turn.engine,
            nativeSessionId: reply.nativeSessionId,
            cwd: turn.cwd,
            window: { from: turn.startedAt, to: new Date(Date.parse(turn.endedAt) + LOG_SETTLE_MS).toISOString() },
            ...(this.home ? { home: this.home } : {}),
          })
        : { usage: null, warning: null }
      const contextIsPercent = turn.engine === 'claude'
      const reported = {
        ...(reply.usage ? { tokens: reply.usage } : {}),
        ...(reply.context && !contextIsPercent ? { context: reply.context } : {}),
      }
      const usage = mergeUsage(reported, log.usage)
      const measured = measuredContext(turn.engine, log.usage, reply.context)
      const sessionId = this.sessionOf(turn)
      const sessionState = turn.sessionState === 'resumed' && !sessionId ? 'unknown' : turn.sessionState
      this.store.record({
        ...turn,
        ...usage,
        sessionId,
        sessionState,
        contextFirst: turn.engine === 'agy' ? null : measured.first,
        contextLast: measured.last,
      })
      return {
        warnings: log.warning ? [log.warning] : [],
        measured,
      }
    } catch (error) {
      return { warnings: [`token usage was not recorded: ${errorText(error)}`], measured: UNMEASURED }
    }
  }

  private sessionOf(turn: UsedTurn): string | null {
    if (turn.sessionId || turn.role !== 'worker' || !turn.workerId) return turn.sessionId ?? null
    const prior = this.store.workerSession(turn.workerId, turn.turn)
    if (turn.sessionState === 'resumed') return prior
    const fresh = `worker:${turn.workerId}:${turn.turn}`
    if (prior) {
      this.store.recordRotation({
        role: 'worker',
        engine: turn.engine,
        sessionId: prior,
        nextSessionId: fresh,
        reason: turn.resumeAttempted ? 'resume_fallback' : 'unknown',
      })
    }
    return fresh
  }
}
