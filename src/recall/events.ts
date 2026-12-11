import type { MemoryAction, MemoryKind } from '../contracts/api.js'
import type { Database } from '../db/database.js'
import { now } from '../shared/clock.js'

export type MemoryWrite = {
  kind: MemoryKind
  action: MemoryAction
  itemId: number
  name: string
  revision: number
  taskId?: string
}

export function recordMemoryEvent(database: Database, write: MemoryWrite): void {
  const turn = database.prepare(`SELECT id FROM orchestrator_turns WHERE status = 'in_progress' ORDER BY id DESC LIMIT 1`).get()
  database
    .prepare(
      `INSERT INTO memory_events (kind, action, item_id, name, revision, at, task_id, orchestrator_turn_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(write.kind, write.action, write.itemId, write.name, write.revision, now(), write.taskId ?? null, turn ? Number(turn.id) : null)
}
