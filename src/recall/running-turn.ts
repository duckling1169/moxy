import type { Database } from '../db/database.js'

export function runningTurnId(database: Database): number | null {
  const turn = database.prepare(`SELECT id FROM orchestrator_turns WHERE status = 'in_progress' ORDER BY id DESC LIMIT 1`).get()
  return turn ? Number(turn.id) : null
}
