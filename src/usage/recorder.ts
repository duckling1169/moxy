import type { Engine } from '../contracts/engines.js'
import type { TokenUsage, UsageRole } from '../contracts/usage.js'
import { errorText } from '../shared/errors.js'
import { mergeUsage } from './merge.js'
import { sessionLogUsage } from './session-log.js'
import type { UsageStore } from './store.js'

export type UsedTurn = {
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
      this.store.record({ ...turn, ...usage })
      return {
        warnings: log.warning ? [log.warning] : [],
        measured: { first: log.usage?.firstContext ?? null, last: log.usage?.contextUsed ?? null },
      }
    } catch (error) {
      return { warnings: [`token usage was not recorded: ${errorText(error)}`], measured: UNMEASURED }
    }
  }
}
