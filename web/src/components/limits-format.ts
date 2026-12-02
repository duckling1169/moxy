import type { Limit } from '../../../src/contracts/api'
import { clockTime, resetDateTime } from '../lib/format'

export function remainingPercent(limit: Limit | undefined): number | null {
  return limit ? Math.max(0, Math.min(100, Math.round(100 - limit.usedPercent))) : null
}

export function remainingText(limit: Limit | undefined): string {
  const pct = remainingPercent(limit)
  return pct === null ? '—' : `${pct}%`
}

export function quotaTone(limit: Limit | undefined, offline: boolean): 'faint' | 'destructive' | 'warning' | 'default' {
  const pct = remainingPercent(limit)
  if (offline || pct === null) return 'faint'
  if (pct <= 10) return 'destructive'
  if (pct <= 25) return 'warning'
  return 'default'
}

export function quotaBarClass(limit: Limit, offline: boolean): string {
  if (offline) return 'bg-faint/50'
  const pct = remainingPercent(limit) ?? 0
  if (pct <= 10) return 'bg-destructive'
  if (pct <= 25) return 'bg-warning'
  return 'bg-success'
}

export function limitLabel(name: string): string {
  if (name === '5h') return '5-hour window'
  if (name === 'week') return '7-day window'
  return name
}

export function shortLimitLabel(name: string): string {
  return name === 'week' ? '7d' : name
}

function limitPriority(name: string): number {
  if (name === '5h') return 0
  if (name === 'week') return 1
  return 2
}

export function orderedLimits(items: Limit[]): Limit[] {
  return [...items].sort((a, b) => limitPriority(a.name) - limitPriority(b.name))
}

export function observation(limit: Limit | undefined): string {
  if (!limit) return 'No limit reading available'
  const reset = resetDateTime(limit.resetsAt) ?? 'unknown'
  const stale = limit.stale ? 'Stale reading · ' : ''
  const observed = limit.observedAt ? `Observed ${clockTime(limit.observedAt)}` : 'Observation time unavailable'
  return `Resets ${reset} · ${stale}${observed}`
}
