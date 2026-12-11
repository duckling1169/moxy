import type { Database } from '../db/database.js'
import type { Row } from '../db/rows.js'

export type AuditFilter = {
  from: string
  to: string
  engine?: string
  role?: string
  session?: string
  after: number
  limit: number
}

export class UsageAudit {
  constructor(private readonly database: Database) {}

  list(kind: 'context' | 'rotation', filter: AuditFilter): { rows: Row[]; next: number | null } {
    const context = kind === 'context'
    const table = context ? 'turn_usage' : 'rotation_events'
    const time = context ? 'started_at' : 'occurred_at'
    const fields = context
      ? 'rowid AS id, role, worker_id, turn, engine, model, session_id, session_state, started_at, ended_at, context_first, context_last, context_size, calls, input_tokens, cache_read_tokens, cache_write_tokens, output_tokens'
      : 'id, occurred_at, role, engine, session_id, next_session_id, reason, context_used, context_unit, context_tokens, threshold'
    const rows = this.database
      .prepare(
        `SELECT ${fields} FROM ${table} WHERE ${time} >= ? AND ${time} < ? AND rowid > ?
       AND (? IS NULL OR engine = ?) AND (? IS NULL OR role = ?) AND (? IS NULL OR session_id = ?)
       ORDER BY rowid LIMIT ?`,
      )
      .all(
        filter.from,
        filter.to,
        filter.after,
        filter.engine ?? null,
        filter.engine ?? null,
        filter.role ?? null,
        filter.role ?? null,
        filter.session ?? null,
        filter.session ?? null,
        filter.limit + 1,
      ) as Row[]
    const more = rows.length > filter.limit
    const page = rows.slice(0, filter.limit)
    return { rows: page, next: more ? Number(page.at(-1)?.id) : null }
  }
}
