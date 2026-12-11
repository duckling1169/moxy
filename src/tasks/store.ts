import type { ClosedTaskStatus, Merge, MergeStatus, Task, TaskStatus } from '../contracts/api.js'
import type { Database } from '../db/database.js'
import { textOrNull } from '../db/rows.js'
import type { Row } from '../db/rows.js'
import { now } from '../shared/clock.js'

export type TaskFields = Partial<Pick<Task, 'title' | 'plan' | 'testing'>>

export type TaskMutation = TaskFields & {
  status?: TaskStatus
  revision?: string | null
  howToTry?: string
  statusReason?: string | null
  replacedBy?: string | null
  waitingOn?: string | null
}

const STATE_COLUMNS = [
  ['statusReason', 'status_reason'],
  ['replacedBy', 'replaced_by'],
  ['waitingOn', 'waiting_on'],
] as const

const FIELD_COLUMNS = ['title', 'plan', 'testing'] as const

export class TaskStore {
  constructor(private readonly database: Database) {}

  transaction<T>(work: () => T): T {
    return this.database.transaction(work)
  }

  repos(id: string): string[] {
    return this.database
      .prepare('SELECT repo_root FROM task_repo_links WHERE task_id = ? ORDER BY repo_root')
      .all(id)
      .map(row => String(row.repo_root))
  }

  setRepos(id: string, repos: readonly string[]): void {
    this.database.prepare('DELETE FROM task_repo_links WHERE task_id = ?').run(id)
    const insert = this.database.prepare('INSERT INTO task_repo_links (task_id, repo_root) VALUES (?, ?)')
    for (const root of repos) insert.run(id, root)
  }

  create(task: Pick<Task, 'id' | 'title' | 'repoRoot' | 'plan' | 'testing'>): Task {
    const at = now()
    this.database
      .prepare(
        `INSERT INTO tasks (id, title, repo_root, plan, testing, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'in_progress', ?, ?)`,
      )
      .run(task.id, task.title, task.repoRoot, task.plan, task.testing, at, at)
    return this.mustGet(task.id)
  }

  update(id: string, mutation: TaskMutation): Task {
    const { assignments, values } = [fieldAssignments, stateAssignments, deliveryAssignments].reduce<Assignments>(
      (all, build) => {
        const part = build(mutation)
        return { assignments: [...all.assignments, ...part.assignments], values: [...all.values, ...part.values] }
      },
      { assignments: [], values: [] },
    )
    if (assignments.length) {
      this.changed(
        this.database.prepare(`UPDATE tasks SET ${assignments.join(', ')}, updated_at = ? WHERE id = ?`).run(...values, now(), id),
        id,
      )
    }
    return this.mustGet(id)
  }

  get(id: string): Task | null {
    const row = this.database.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Row | undefined
    return row ? toTask(row) : null
  }

  mustGet(id: string): Task {
    const task = this.get(id)
    if (!task) throw new Error(`unknown task ${id}`)
    return task
  }

  list(): Task[] {
    return (this.database.prepare('SELECT * FROM tasks ORDER BY updated_at DESC, id DESC').all() as Row[]).map(toTask)
  }

  listOpen(): Task[] {
    return (
      this.database
        .prepare(`SELECT * FROM tasks WHERE status IN ('in_progress', 'on_hold') ORDER BY updated_at DESC, id DESC`)
        .all() as Row[]
    ).map(toTask)
  }

  count(status: ClosedTaskStatus): number {
    return Number(this.database.prepare('SELECT COUNT(*) AS total FROM tasks WHERE status = ?').get(status)?.total ?? 0)
  }

  listPage(status: ClosedTaskStatus, options: { limit?: number; before?: string } = {}): { tasks: Task[]; cursor: string | null } {
    const limit = Math.max(1, Math.min(options.limit ?? 20, 100))
    const parsed = options.before ? parseKeyCursor(options.before) : null
    if (options.before && !parsed) throw new Error('invalid task cursor')
    const rows = (
      parsed
        ? this.database
            .prepare('SELECT * FROM tasks WHERE status = ? AND (updated_at, id) < (?, ?) ORDER BY updated_at DESC, id DESC LIMIT ?')
            .all(status, parsed.at, parsed.id, limit + 1)
        : this.database.prepare('SELECT * FROM tasks WHERE status = ? ORDER BY updated_at DESC, id DESC LIMIT ?').all(status, limit + 1)
    ) as Row[]
    const hasMore = rows.length > limit
    const selected = (hasMore ? rows.slice(0, limit) : rows).map(toTask)
    const oldest = hasMore ? selected.at(-1) : undefined
    return { tasks: selected, cursor: oldest ? `${oldest.updatedAt}|${oldest.id}` : null }
  }

  startMerge(merge: Pick<Merge, 'taskId' | 'workerId' | 'repoRoot' | 'branch'>): number {
    const row = this.database
      .prepare(
        `INSERT INTO merges (task_id, worker_id, repo_root, branch, status, started_at) VALUES (?, ?, ?, ?, 'in_progress', ?) RETURNING id`,
      )
      .get(merge.taskId, merge.workerId, merge.repoRoot, merge.branch, now()) as Row
    return Number(row.id)
  }

  endMerge(id: number, ending: { status: 'completed' | 'failed'; revision: string | null; error: string | null }): Merge {
    this.database
      .prepare(`UPDATE merges SET status = ?, revision = ?, error = ?, ended_at = ? WHERE id = ? AND status = 'in_progress'`)
      .run(ending.status, ending.revision, ending.error, now(), id)
    return this.mustGetMerge(id)
  }

  interruptRunningMerges(reason: string): Merge[] {
    const rows = this.database
      .prepare(`UPDATE merges SET status = 'cancelled', error = ?, ended_at = ? WHERE status = 'in_progress' RETURNING *`)
      .all(reason, now()) as Row[]
    return rows.map(toMerge)
  }

  merges(taskId: string): Merge[] {
    return (this.database.prepare('SELECT * FROM merges WHERE task_id = ? ORDER BY id').all(taskId) as Row[]).map(toMerge)
  }

  private mustGetMerge(id: number): Merge {
    const row = this.database.prepare('SELECT * FROM merges WHERE id = ?').get(id) as Row | undefined
    if (!row) throw new Error(`unknown merge ${id}`)
    return toMerge(row)
  }

  private changed(run: { changes: number | bigint }, id: string): void {
    if (Number(run.changes) === 0) throw new Error(`unknown task ${id}`)
  }
}

type Assignments = { assignments: string[]; values: (string | null)[] }

function fieldAssignments(mutation: TaskMutation): Assignments {
  const assignments: string[] = []
  const values: (string | null)[] = []
  for (const column of FIELD_COLUMNS) {
    const value = mutation[column]
    if (value !== undefined) {
      assignments.push(`${column} = ?`)
      values.push(value)
    }
  }
  return { assignments, values }
}

function stateAssignments(mutation: TaskMutation): Assignments {
  const assignments: string[] = []
  const values: (string | null)[] = []
  const { status } = mutation
  if (status !== undefined) {
    assignments.push('status = ?')
    values.push(status)
    if (status === 'in_progress' || status === 'completed') assignments.push('status_reason = NULL', 'replaced_by = NULL')
  }
  const clearsWaiting = status !== undefined && status !== 'in_progress'
  for (const [key, column] of STATE_COLUMNS) {
    const value = key === 'waitingOn' && clearsWaiting ? null : mutation[key]
    if (value !== undefined) {
      assignments.push(`${column} = ?`)
      values.push(value)
    }
  }
  return { assignments, values }
}

function deliveryAssignments(mutation: TaskMutation): Assignments {
  const assignments: string[] = []
  const values: (string | null)[] = []
  if (mutation.revision !== undefined) {
    assignments.push('revision = ?')
    values.push(mutation.revision)
  }
  if (mutation.howToTry !== undefined) {
    assignments.push('how_to_try = ?')
    values.push(mutation.howToTry)
  }
  return { assignments, values }
}

function parseKeyCursor(cursor: string): { at: string; id: string } | null {
  const sep = cursor.indexOf('|')
  if (sep <= 0 || sep === cursor.length - 1) return null
  return { at: cursor.slice(0, sep), id: cursor.slice(sep + 1) }
}

function toTask(row: Row): Task {
  return {
    id: String(row.id),
    title: String(row.title),
    repoRoot: textOrNull(row, 'repo_root'),
    plan: String(row.plan),
    testing: String(row.testing),
    status: String(row.status) as TaskStatus,
    revision: textOrNull(row, 'revision'),
    howToTry: textOrNull(row, 'how_to_try'),
    statusReason: textOrNull(row, 'status_reason'),
    replacedBy: textOrNull(row, 'replaced_by'),
    waitingOn: textOrNull(row, 'waiting_on'),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function toMerge(row: Row): Merge {
  return {
    id: Number(row.id),
    taskId: String(row.task_id),
    workerId: String(row.worker_id),
    repoRoot: String(row.repo_root),
    branch: String(row.branch),
    status: String(row.status) as MergeStatus,
    revision: textOrNull(row, 'revision'),
    error: textOrNull(row, 'error'),
    startedAt: String(row.started_at),
    endedAt: textOrNull(row, 'ended_at'),
  }
}
