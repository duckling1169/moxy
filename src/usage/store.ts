import type { Engine } from '../contracts/engines.js'
import type { TurnUsage, UsageRole } from '../contracts/usage.js'
import type { Database } from '../db/database.js'
import { numberOrNull, textOrNull } from '../db/rows.js'
import { now } from '../shared/clock.js'
import type { Row } from '../db/rows.js'

export type UsageRecord = TurnUsage & {
  sessionId?: string | null
  sessionState?: 'fresh' | 'resumed' | 'unknown'
  contextFirst?: number | null
  contextLast?: number | null
  role: UsageRole
  workerId: string | null
  turn: number
  engine: Engine
  model: string | null
  effort: string | null
  startedAt: string
  endedAt: string
}

export type RotationRecord = {
  role: UsageRole
  engine: Engine
  sessionId: string
  nextSessionId: string
  reason: string
  contextUsed?: number | null
  contextUnit?: 'tokens' | 'percent' | null
  contextTokens?: number | null
  threshold?: number | null
}

export type UsageTotals = {
  engine: string
  role: UsageRole
  turns: number
  calls: number | null
  input: number | null
  cacheRead: number | null
  cacheWrite: number | null
  output: number | null
}

export class UsageStore {
  constructor(private readonly database: Database) {}

  record(usage: UsageRecord): void {
    this.database
      .prepare(
        `INSERT INTO turn_usage (role, worker_id, turn, engine, model, effort, started_at, ended_at, calls, input_tokens, cache_read_tokens, cache_write_tokens, output_tokens, context_used, context_size, session_id, session_state, context_first, context_last)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (role, worker_id, turn) DO UPDATE SET engine=excluded.engine, model=excluded.model, effort=excluded.effort,
         started_at=excluded.started_at, ended_at=excluded.ended_at, calls=excluded.calls, input_tokens=excluded.input_tokens,
         cache_read_tokens=excluded.cache_read_tokens, cache_write_tokens=excluded.cache_write_tokens, output_tokens=excluded.output_tokens,
         context_used=excluded.context_used, context_size=excluded.context_size, session_id=excluded.session_id,
         session_state=excluded.session_state, context_first=excluded.context_first, context_last=excluded.context_last`,
      )
      .run(
        usage.role,
        usage.workerId ?? '',
        usage.turn,
        usage.engine,
        usage.model,
        usage.effort,
        usage.startedAt,
        usage.endedAt,
        usage.calls,
        usage.input,
        usage.cacheRead,
        usage.cacheWrite,
        usage.output,
        usage.contextUsed,
        usage.contextSize,
        usage.sessionId ?? null,
        usage.sessionState ?? null,
        usage.contextFirst ?? null,
        usage.contextLast ?? null,
      )
  }

  workerSession(workerId: string, before = Number.MAX_SAFE_INTEGER): string | null {
    const row = this.database
      .prepare("SELECT session_id FROM turn_usage WHERE role = 'worker' AND worker_id = ? AND turn < ? ORDER BY turn DESC LIMIT 1")
      .get(workerId, before) as Row | undefined
    return row ? textOrNull(row, 'session_id') : null
  }

  recordRotation(event: RotationRecord): void {
    this.database
      .prepare(
        `INSERT INTO rotation_events (occurred_at, role, engine, session_id, next_session_id, reason, context_used, context_unit, context_tokens, threshold)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        now(),
        event.role,
        event.engine,
        event.sessionId,
        event.nextSessionId,
        event.reason,
        event.contextUsed ?? null,
        event.contextUnit ?? null,
        event.contextTokens ?? null,
        event.threshold ?? null,
      )
  }

  forWorker(workerId: string): Map<number, TurnUsage> {
    const rows = this.database.prepare(`SELECT * FROM turn_usage WHERE role = 'worker' AND worker_id = ?`).all(workerId) as Row[]
    return new Map(
      rows.map(row => [
        Number(row.turn),
        {
          calls: numberOrNull(row, 'calls'),
          input: numberOrNull(row, 'input_tokens'),
          cacheRead: numberOrNull(row, 'cache_read_tokens'),
          cacheWrite: numberOrNull(row, 'cache_write_tokens'),
          output: numberOrNull(row, 'output_tokens'),
          contextUsed: numberOrNull(row, 'context_used'),
          contextSize: numberOrNull(row, 'context_size'),
        },
      ]),
    )
  }

  totals(range: { from: string; to: string }): UsageTotals[] {
    const rows = this.database
      .prepare(
        `SELECT engine, role, COUNT(*) AS turns, SUM(calls) AS calls, SUM(input_tokens) AS input, SUM(cache_read_tokens) AS cache_read,
                SUM(cache_write_tokens) AS cache_write, SUM(output_tokens) AS output
         FROM turn_usage WHERE started_at >= ? AND started_at < ? GROUP BY engine, role ORDER BY engine, role`,
      )
      .all(range.from, range.to) as Row[]
    return rows.map(row => ({
      engine: String(textOrNull(row, 'engine')),
      role: String(row.role) as UsageRole,
      turns: Number(row.turns),
      calls: numberOrNull(row, 'calls'),
      input: numberOrNull(row, 'input'),
      cacheRead: numberOrNull(row, 'cache_read'),
      cacheWrite: numberOrNull(row, 'cache_write'),
      output: numberOrNull(row, 'output'),
    }))
  }
}
