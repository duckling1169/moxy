// Limits parsers, ported from alethe-orchestrate's `orchestrate.py` (`quota_window`, `claude_quota`,
// `agy_quota`, `codex_quota`; MIT). Codex is read from the app-server's `account/rateLimits/read`
// answer instead of rollout files. Malformed or unknown limits are skipped, never fatal.

import type { Limit } from '../../contracts/api.js'

const CLAUDE_LIMITS: Record<string, string> = { five_hour: '5h', seven_day: 'week', seven_day_opus: 'opus', opus: 'opus' }
const CODEX_LIMITS: Record<number, string> = { 300: '5h', 10080: 'week' }
const AGY_LIMITS: Record<string, string> = {
  'gemini-5h': '5h',
  'gemini-weekly': 'week',
  'gemini-argon-wtu-weekly': 'argon',
  '3p-5h': '3p-5h',
  '3p-weekly': '3p-week',
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function timestamp(value: unknown): string | null {
  let ms = NaN
  if (typeof value === 'number' && Number.isFinite(value)) ms = value * 1000
  else if (typeof value === 'string') ms = Date.parse(value)
  if (!Number.isFinite(ms)) return null
  const date = new Date(ms)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function limit(name: string, { percent, reset, observedAt }: { percent: number | null; reset: unknown; observedAt: string }): Limit | null {
  const resetsAt = timestamp(reset)
  if (percent === null || percent < 0 || percent > 100 || resetsAt === null) return null
  return { name, usedPercent: Math.round(percent * 10000) / 10000, resetsAt, stale: false, observedAt }
}

const nonEmpty = (limits: Limit[]): Limit[] | null => (limits.length ? limits : null)

export function jsonValues(text: string): unknown[] {
  try {
    const whole = JSON.parse(text) as unknown
    return Array.isArray(whole) ? whole : [whole]
  } catch {
    return text.split(/\r?\n/).flatMap(line => {
      try {
        return line.trim() ? [JSON.parse(line) as unknown] : []
      } catch {
        return []
      }
    })
  }
}

function codexSnapshot(result: Obj): Obj | null {
  const byId = isObj(result.rateLimitsByLimitId) ? result.rateLimitsByLimitId.codex : undefined
  if (isObj(byId)) return byId
  if (isObj(result.rateLimits)) return result.rateLimits
  return isObj(result.primary) ? result : null
}

function parseCodexWindow(raw: unknown, observedAt: string): Limit | null {
  if (!isObj(raw)) return null
  const name = CODEX_LIMITS[num(raw.windowDurationMins) ?? -1]
  return name ? limit(name, { percent: num(raw.usedPercent), reset: raw.resetsAt, observedAt }) : null
}

export function parseCodexRateLimits(result: unknown, observedAt: string): Limit[] | null {
  if (!isObj(result)) return null
  const snapshot = codexSnapshot(result)
  if (!snapshot || (snapshot.limitId != null && snapshot.limitId !== 'codex')) return null
  const limits = (['primary', 'secondary'] as const)
    .map(key => parseCodexWindow(snapshot[key], observedAt))
    .filter((entry): entry is Limit => entry !== null)
  return nonEmpty(limits)
}

function parseAgyBucket(bucket: unknown, observedAt: string): Limit | null {
  if (!isObj(bucket)) return null
  const name = typeof bucket.id === 'string' ? AGY_LIMITS[bucket.id] : undefined
  const remaining = num(bucket.remaining_fraction)
  return name && remaining !== null ? limit(name, { percent: (1 - remaining) * 100, reset: bucket.reset_time, observedAt }) : null
}

export function parseAgyUsage(stdout: string, observedAt: string): Limit[] | null {
  const event = jsonValues(stdout)
    .reverse()
    .find((v): v is Obj => isObj(v) && v.status === 'SUCCESS' && isObj(v.command))
  const data = event && (event.command as Obj).data
  if (!isObj(data) || !Array.isArray(data.groups)) return null
  const limits: Limit[] = []
  for (const group of data.groups) {
    if (!isObj(group) || !Array.isArray(group.buckets)) continue
    for (const bucket of group.buckets) {
      const entry = parseAgyBucket(bucket, observedAt)
      if (entry) limits.push(entry)
    }
  }
  return nonEmpty(limits)
}

export function parseClaudeRateLimit(stdout: string, observedAt: string): Limit[] | null {
  const event = jsonValues(stdout)
    .reverse()
    .find((v): v is Obj => isObj(v) && v.type === 'rate_limit_event')
  const info = event?.rate_limit_info
  if (!isObj(info) || !isObj(info.unifiedWindows)) return null
  const limits = new Map<string, Limit>()
  for (const [key, name] of Object.entries(CLAUDE_LIMITS)) {
    const raw = info.unifiedWindows[key]
    if (!isObj(raw) || limits.has(name)) continue
    const fraction = num(raw.utilization)
    const entry = limit(name, { percent: fraction === null ? null : fraction * 100, reset: raw.resetsAt, observedAt })
    if (entry) limits.set(name, entry)
  }
  return nonEmpty([...limits.values()])
}
