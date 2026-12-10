import type { TokenUsage } from '../../../contracts/usage.js'
import { NO_TOKEN_USAGE } from '../../../contracts/usage.js'
import { record } from './air-meta.js'

const count = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)

// Reads the unstable `usage` field of an ACP prompt response: https://agentclientprotocol.com/protocol/draft/schema
// codex-acp counts thought tokens inside outputTokens; other agents report them separately.
export function promptUsage(response: unknown, engine: string): TokenUsage | undefined {
  const usage = record(record(response)?.['usage'])
  if (!usage) return undefined
  const output = count(usage['outputTokens'])
  const thought = count(usage['thoughtTokens'])
  const reported = {
    ...NO_TOKEN_USAGE,
    input: count(usage['inputTokens']),
    cacheRead: count(usage['cachedReadTokens']),
    cacheWrite: count(usage['cachedWriteTokens']),
    output: output !== null && thought !== null && engine !== 'codex' ? output + thought : output,
  }
  return Object.values(reported).some(value => value !== null) ? reported : undefined
}
