import type { TokenUsage, TurnUsage } from '../contracts/usage.js'
import { NO_TURN_USAGE } from '../contracts/usage.js'
import type { LogUsage } from './sum.js'

export type ReportedUsage = { tokens?: TokenUsage; context?: { used: number; limit: number } }

export function mergeUsage(reported: ReportedUsage, log: LogUsage | null): TurnUsage {
  const from = reported.tokens
  return {
    ...NO_TURN_USAGE,
    calls: from?.calls ?? log?.tokens.calls ?? null,
    input: from?.input ?? log?.tokens.input ?? null,
    cacheRead: from?.cacheRead ?? log?.tokens.cacheRead ?? null,
    cacheWrite: from?.cacheWrite ?? log?.tokens.cacheWrite ?? null,
    output: from?.output ?? log?.tokens.output ?? null,
    contextUsed: reported.context?.used ?? log?.contextUsed ?? null,
    contextSize: reported.context?.limit ?? log?.contextSize ?? null,
  }
}
