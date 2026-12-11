import type { TokenUsage } from '../contracts/usage.js'

export type LogUsage = { tokens: TokenUsage; contextUsed: number | null; contextSize: number | null; firstContext?: number | null }

export function sum<T>(items: readonly T[], pick: (item: T) => number): number {
  return items.reduce((total, item) => total + pick(item), 0)
}
