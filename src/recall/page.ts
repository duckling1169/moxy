import type { RecallPage } from '../contracts/recall.js'

export type PageInput = { limit?: number; offset?: number }

export function pageBounds({ limit = 5, offset = 0 }: PageInput): [number, number] {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new Error('limit must be between 1 and 50')
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('offset must be a nonnegative integer')
  return [limit, offset]
}

export function pageOf<T>(items: T[], total: number, offset: number): RecallPage<T> {
  const end = offset + items.length
  const omittedCount = Math.max(0, total - end)
  return { items, nextOffset: omittedCount ? end : null, omittedCount }
}
