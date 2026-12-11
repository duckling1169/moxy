import { record } from '../engines/adapters/acp/air-meta.js'
import type { TokenUsage } from '../contracts/usage.js'
import { NO_TOKEN_USAGE } from '../contracts/usage.js'
import { jsonLines } from './json-lines.js'
import type { TurnWindow } from './json-lines.js'
import { sum } from './sum.js'
import type { LogUsage } from './sum.js'

type Call = { at: string; input: number; cacheRead: number; cacheWrite: number; output: number }

const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0)

// Reads the Claude Code session log: https://code.claude.com/docs/en/claude-directory
export function claudeLogUsage(text: string, window: TurnWindow): LogUsage {
  const calls = new Map<string, Call>()
  for (const entry of jsonLines(text)) {
    const message = record(entry['message'])
    const usage = record(message?.['usage'])
    const at = entry['timestamp']
    if (entry['type'] !== 'assistant' || !message || !usage || typeof at !== 'string' || message['model'] === '<synthetic>') continue
    if (at < window.from || at > window.to) continue
    const id = typeof message['id'] === 'string' ? message['id'] : String(entry['uuid'])
    const call: Call = {
      at: calls.get(id)?.at ?? at,
      input: count(usage['input_tokens']),
      cacheRead: count(usage['cache_read_input_tokens']),
      cacheWrite: count(usage['cache_creation_input_tokens']),
      output: count(usage['output_tokens']),
    }
    const seen = calls.get(id)
    if (!seen || call.output >= seen.output) calls.set(id, call)
  }
  const all = [...calls.values()].sort((a, b) => a.at.localeCompare(b.at))
  const last = all.at(-1)
  if (!last) throw new Error('the Claude session log has no model calls in this turn')
  const tokens: TokenUsage = {
    ...NO_TOKEN_USAGE,
    calls: all.length,
    input: sum(all, call => call.input),
    cacheRead: sum(all, call => call.cacheRead),
    cacheWrite: sum(all, call => call.cacheWrite),
    output: sum(all, call => call.output),
  }
  const first = all[0] ?? last
  return {
    tokens,
    contextUsed: last.input + last.cacheRead + last.cacheWrite,
    contextSize: null,
    firstContext: first.input + first.cacheRead + first.cacheWrite,
  }
}
