import type { TurnUsage } from '../contracts/usage.js'

function compact(value: number): string {
  if (value >= 1_000_000) return `${trim(value / 1_000_000)}M`
  if (value >= 1_000) return `${trim(value / 1_000)}k`
  return String(value)
}

const trim = (value: number): string => (value >= 100 ? value.toFixed(0) : value.toFixed(1).replace(/\.0$/, ''))

export type UsageFigures = Omit<TurnUsage, 'contextUsed' | 'contextSize'> & { contextUsed?: number | null; contextSize?: number | null }

export function usageLine(usage: UsageFigures): string | null {
  const parts: string[] = []
  if (usage.calls !== null) parts.push(`${usage.calls} calls`)
  if (usage.input !== null || usage.cacheRead !== null || usage.cacheWrite !== null) {
    const cached = usage.cacheRead ?? 0
    const total = (usage.input ?? 0) + cached + (usage.cacheWrite ?? 0)
    const share = usage.cacheRead !== null && total > 0 ? ` (${Math.round((cached / total) * 100)}% cached)` : ''
    parts.push(`${compact(total)} in${share}`)
  }
  if (usage.output !== null) parts.push(`${compact(usage.output)} out`)
  if (usage.contextUsed != null)
    parts.push(`ctx ${compact(usage.contextUsed)}${usage.contextSize == null ? '' : `/${compact(usage.contextSize)}`}`)
  return parts.length ? `usage: ${parts.join(' · ')}` : null
}
