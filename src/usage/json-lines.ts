import { record } from '../engines/adapters/acp/air-meta.js'

export type TurnWindow = { from: string; to: string }

export function jsonLines(text: string): Record<string, unknown>[] {
  const entries: Record<string, unknown>[] = []
  let broken = 0
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const entry = record(JSON.parse(line))
      if (entry) entries.push(entry)
    } catch {
      broken++
    }
  }
  if (entries.length === 0 && broken > 0) throw new Error('the session log could not be parsed')
  return entries
}
