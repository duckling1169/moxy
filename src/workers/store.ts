import type { Turn, TurnDiagnostics, TurnSender, TurnStatus, Worker } from '../contracts/api.js'
import type { Engine } from '../contracts/engines.js'
import type { Database } from '../db/database.js'
import { textOrNull, turnFields } from '../db/rows.js'
import type { Row } from '../db/rows.js'
import { workerTurnEnded } from '../orchestrator/worker-events.js'
import type { ConversationStore } from '../orchestrator/store.js'
import { now } from '../shared/clock.js'

export type EndedTurnStatus = Exclude<TurnStatus, 'in_progress'>

export type NewWorker = Pick<Worker, 'id' | 'taskId' | 'title' | 'why' | 'engine' | 'model' | 'effort' | 'folder' | 'cwd' | 'repo'>

export type TurnEnding = {
  deliveryWarnings?: string[]
  diagnostics?: TurnDiagnostics
  status: EndedTurnStatus
  output: string | null
  error: string | null
  nativeSessionId?: string | null
}

export type TurnRef = { workerId: string; number: number }

const WORKER_SELECT = `
  SELECT w.*, t.status AS status, t.number AS turn_count, t.started_at AS turn_started_at
  FROM workers w
  JOIN worker_turns t ON t.worker_id = w.id AND t.number = (SELECT MAX(number) FROM worker_turns WHERE worker_id = w.id)`

export class WorkerStore {
  constructor(
    private readonly database: Database,
    private readonly conversation?: Pick<ConversationStore, 'receive'>,
  ) {}

  create(worker: NewWorker, input: string): Worker {
    this.database.transaction(() => {
      if (worker.taskId && this.database.prepare('SELECT status FROM tasks WHERE id = ?').get(worker.taskId)?.status === 'completed') {
        throw new Error(`task ${worker.taskId} is completed; reopen it first`)
      }
      this.database
        .prepare(
          `INSERT INTO workers (id, task_id, title, why, engine, model, effort, folder, cwd, repo_root, branch, base, base_commit, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          worker.id,
          worker.taskId,
          worker.title,
          worker.why,
          worker.engine,
          worker.model,
          worker.effort,
          worker.folder,
          worker.cwd,
          worker.repo?.root ?? null,
          worker.repo?.branch ?? null,
          worker.repo?.base ?? null,
          worker.repo?.baseCommit ?? null,
          now(),
        )
      this.insertTurn({ workerId: worker.id, number: 1 }, worker, { input, sender: 'moxy' })
    })
    return this.mustGet(worker.id)
  }

  startTurn(workerId: string, input: string, sender: TurnSender = 'moxy'): number {
    return this.database.transaction(() => {
      const worker = this.mustGet(workerId)
      if (worker.status === 'in_progress') throw new Error(`worker ${workerId} is still working; wait for it or stop it first`)
      const number = worker.turnCount + 1
      this.insertTurn({ workerId, number }, worker, { input, sender })
      return number
    })
  }

  endTurn(ref: TurnRef, ending: TurnEnding): Turn {
    return this.database.transaction(() => {
      const ended = this.database
        .prepare(
          `UPDATE worker_turns SET status = ?, output = ?, error = ?, ended_at = ? WHERE worker_id = ? AND number = ? AND status = 'in_progress'`,
        )
        .run(ending.status, ending.output, ending.error, now(), ref.workerId, ref.number)
      if (ended.changes === 0 && ending.output !== null) {
        this.database
          .prepare('UPDATE worker_turns SET output = ? WHERE worker_id = ? AND number = ? AND output IS NULL')
          .run(ending.output, ref.workerId, ref.number)
      }
      if (ending.diagnostics) {
        this.database
          .prepare('UPDATE worker_turns SET diagnostics_json = ? WHERE worker_id = ? AND number = ?')
          .run(JSON.stringify(ending.diagnostics), ref.workerId, ref.number)
      }
      if (ending.nativeSessionId) {
        this.database.prepare('UPDATE workers SET native_session_id = ? WHERE id = ?').run(ending.nativeSessionId, ref.workerId)
      }
      const turn = this.turn(ref)
      if (ended.changes > 0) this.recordCompletion(ref.workerId, turn, ending.deliveryWarnings)
      return turn
    })
  }

  stopRunningTurn(workerId: string): TurnRef | null {
    return this.endRunning('cancelled', null, { workerId })[0] ?? null
  }

  interruptRunningTurns(reason: string): TurnRef[] {
    return this.endRunning('cancelled', reason)
  }

  get(id: string): Worker | null {
    const row = this.database.prepare(`${WORKER_SELECT} WHERE w.id = ?`).get(id) as Row | undefined
    return row ? toWorker(row) : null
  }

  mustGet(id: string): Worker {
    const worker = this.get(id)
    if (!worker) throw new Error(`unknown worker ${id}`)
    return worker
  }

  list(): Worker[] {
    return (this.database.prepare(`${WORKER_SELECT} ORDER BY w.created_at DESC, w.id DESC`).all() as Row[]).map(toWorker)
  }

  listForTask(taskId: string): Worker[] {
    return (this.database.prepare(`${WORKER_SELECT} WHERE w.task_id = ? ORDER BY w.created_at`).all(taskId) as Row[]).map(toWorker)
  }

  listForTasks(taskIds: readonly string[]): Worker[] {
    if (taskIds.length === 0) return []
    const placeholders = taskIds.map(() => '?').join(', ')
    return (
      this.database
        .prepare(`${WORKER_SELECT} WHERE w.task_id IN (${placeholders}) ORDER BY w.created_at DESC, w.id DESC`)
        .all(...taskIds) as Row[]
    ).map(toWorker)
  }

  countStandalone(): number {
    return Number(this.database.prepare('SELECT COUNT(*) AS total FROM workers WHERE task_id IS NULL').get()?.total ?? 0)
  }

  listStandalonePage(options: { limit?: number; before?: string } = {}): { workers: Worker[]; cursor: string | null } {
    const limit = Math.max(1, Math.min(options.limit ?? 20, 100))
    const sep = options.before ? options.before.indexOf('|') : -1
    if (options.before && (sep <= 0 || sep === options.before.length - 1)) throw new Error('invalid worker cursor')
    const rows = (
      options.before
        ? this.database
            .prepare(
              `${WORKER_SELECT} WHERE w.task_id IS NULL AND (w.created_at, w.id) < (?, ?) ORDER BY w.created_at DESC, w.id DESC LIMIT ?`,
            )
            .all(options.before.slice(0, sep), options.before.slice(sep + 1), limit + 1)
        : this.database.prepare(`${WORKER_SELECT} WHERE w.task_id IS NULL ORDER BY w.created_at DESC, w.id DESC LIMIT ?`).all(limit + 1)
    ) as Row[]
    const hasMore = rows.length > limit
    const selected = (hasMore ? rows.slice(0, limit) : rows).map(toWorker)
    const oldest = hasMore ? selected.at(-1) : undefined
    return { workers: selected, cursor: oldest ? `${oldest.createdAt}|${oldest.id}` : null }
  }

  turns(workerId: string): Turn[] {
    return (this.database.prepare('SELECT * FROM worker_turns WHERE worker_id = ? ORDER BY number').all(workerId) as Row[]).map(toTurn)
  }

  turnStatus(ref: TurnRef): TurnStatus {
    return this.turn(ref).status
  }

  turn(ref: TurnRef): Turn {
    const row = this.database.prepare('SELECT * FROM worker_turns WHERE worker_id = ? AND number = ?').get(ref.workerId, ref.number) as
      Row | undefined
    if (!row) throw new Error(`unknown turn ${ref.number} of worker ${ref.workerId}`)
    return toTurn(row)
  }

  private insertTurn(ref: TurnRef, settings: Pick<Worker, 'model' | 'effort'>, turn: { input: string; sender: TurnSender }): void {
    this.database
      .prepare(
        `INSERT INTO worker_turns (worker_id, number, model, effort, input, sender, status, started_at) VALUES (?, ?, ?, ?, ?, ?, 'in_progress', ?)`,
      )
      .run(ref.workerId, ref.number, settings.model, settings.effort, turn.input, turn.sender, now())
  }

  private endRunning(status: EndedTurnStatus, error: string | null, filter?: { workerId: string }): TurnRef[] {
    return this.database.transaction(() => {
      const condition = filter ? 'AND worker_id = ?' : ''
      const params = filter ? [filter.workerId] : []
      const rows = this.database
        .prepare(
          `UPDATE worker_turns SET status = ?, error = ?, ended_at = ?
           WHERE status = 'in_progress' ${condition}
           RETURNING worker_id, number`,
        )
        .all(status, error, now(), ...params) as Row[]
      const refs = rows.map(row => ({ workerId: String(row.worker_id), number: Number(row.number) }))
      for (const ref of refs) this.recordCompletion(ref.workerId, this.turn(ref))
      return refs
    })
  }

  private recordCompletion(workerId: string, turn: Turn, warnings?: string[]): void {
    this.conversation?.receive(workerTurnEnded(this.mustGet(workerId), turn, warnings))
  }
}

function toWorker(row: Row): Worker {
  return {
    id: String(row.id),
    taskId: textOrNull(row, 'task_id'),
    title: String(row.title),
    why: String(row.why),
    engine: String(row.engine) as Engine,
    model: textOrNull(row, 'model'),
    effort: textOrNull(row, 'effort'),
    folder: String(row.folder),
    cwd: String(row.cwd),
    repo:
      row.repo_root === null
        ? null
        : { root: String(row.repo_root), branch: String(row.branch), base: String(row.base), baseCommit: String(row.base_commit) },
    nativeSessionId: textOrNull(row, 'native_session_id'),
    createdAt: String(row.created_at),
    status: String(row.status) as TurnStatus,
    turnCount: Number(row.turn_count),
    turnStartedAt: String(row.turn_started_at),
  }
}

function toTurn(row: Row): Turn {
  return {
    ...turnFields(row),
    diagnostics: JSON.parse(String(row.diagnostics_json)) as TurnDiagnostics,
    number: Number(row.number),
    input: String(row.input),
    sender: row.sender === 'user' ? 'user' : 'moxy',
  }
}
