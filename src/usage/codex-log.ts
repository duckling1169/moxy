import { record } from '../engines/adapters/acp/air-meta.js'
import { jsonLines } from './json-lines.js'
import type { TurnWindow } from './json-lines.js'
import { sum } from './sum.js'
import type { LogUsage } from './sum.js'

type Counts = { input: number; cached: number; cacheWrite: number; output: number }
type Call = { at: string; last: Counts; contextSize: number | null }

const COUNT_KEYS = ['input_tokens', 'cached_input_tokens', 'cache_write_input_tokens', 'output_tokens'] as const

function counts(value: unknown): Counts | null {
  const raw = record(value)
  if (!raw) return null
  const [input, cached, cacheWrite, output] = COUNT_KEYS.map(key => (typeof raw[key] === 'number' ? raw[key] : 0))
  return { input: input ?? 0, cached: cached ?? 0, cacheWrite: cacheWrite ?? 0, output: output ?? 0 }
}

const same = (a: Counts | null, b: Counts | null): boolean => JSON.stringify(a) === JSON.stringify(b)

// Reads the Codex rollout log: https://github.com/openai/codex
export function codexLogUsage(text: string, window: TurnWindow): LogUsage {
  const calls: Call[] = []
  let previousTotal: Counts | null = null
  for (const entry of jsonLines(text)) {
    const payload = record(entry['payload'])
    const info = record(payload?.['info'])
    const at = entry['timestamp']
    if (entry['type'] !== 'event_msg' || payload?.['type'] !== 'token_count' || !info || typeof at !== 'string') continue
    const total = counts(info['total_token_usage'])
    const repeated = same(total, previousTotal)
    previousTotal = total
    const last = counts(info['last_token_usage'])
    if (repeated || !last || at < window.from || at > window.to) continue
    const size = info['model_context_window']
    calls.push({ at, last, contextSize: typeof size === 'number' ? size : null })
  }
  calls.sort((a, b) => a.at.localeCompare(b.at))
  const first = calls[0]
  const final = calls.at(-1)
  if (!first || !final) throw new Error('the Codex session log has no model calls in this turn')
  return {
    tokens: {
      calls: calls.length,
      input: sum(calls, call => Math.max(0, call.last.input - call.last.cached - call.last.cacheWrite)),
      cacheRead: sum(calls, call => call.last.cached),
      cacheWrite: sum(calls, call => call.last.cacheWrite),
      output: sum(calls, call => call.last.output),
    },
    contextUsed: final.last.input,
    contextSize: final.contextSize,
    firstContext: first.last.input,
  }
}
