import type { Engine } from '../contracts/engines.js'
import type { TurnUsage, UsageRole } from '../contracts/usage.js'
import type { Database } from '../db/database.js'
import { numberOrNull, textOrNull } from '../db/rows.js'
import type { Row } from '../db/rows.js'

export type UsageRecord = TurnUsage & {
  role: UsageRole
  workerId: string | null
  turn: number
  engine: Engine
  model: string | null
  effort: string | null
  startedAt: string
  endedAt: string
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
        `INSERT OR REPLACE INTO turn_usage (role, worker_id, turn, engine, model, effort, started_at, ended_at, calls, input_tokens, cache_read_tokens, cache_write_tokens, output_tokens, context_used, context_size)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
