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

const LOG_SETTLE_MS = 2000

export class UsageRecorder {
  constructor(
    private readonly store: UsageStore,
    private readonly home?: string,
  ) {}

  async record(turn: UsedTurn, reply: UsedReply): Promise<string[]> {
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
      return log.warning ? [log.warning] : []
    } catch (error) {
      return [`token usage was not recorded: ${errorText(error)}`]
    }
  }
}
