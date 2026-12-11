import type { Project, RecallPage } from '../contracts/recall.js'
import type { Database } from '../db/database.js'
import type { Row } from '../db/rows.js'
import { now } from '../shared/clock.js'
import { hasLink, linksFor, PROJECT_REPO, PROJECT_TASK, replaceLinks } from './links.js'
import { pageBounds, pageOf } from './page.js'
import type { PageInput } from './page.js'

type ProjectInput = Pick<Project, 'name' | 'purpose'> & Partial<Pick<Project, 'taskIds' | 'repos'>>
type ProjectUpdate = Partial<ProjectInput> & { id: number }
type ProjectScope = PageInput & { taskId?: string; repo?: string; includeRetired?: boolean }

export class Projects {
  constructor(private readonly database: Database) {}

  list(input: ProjectScope = {}): RecallPage<Project> {
    const [limit, offset] = pageBounds(input)
    const { where, values } = projectFilters(input)
    const total = Number(this.database.prepare(`SELECT count(*) AS total FROM projects${where}`).get(...values)?.total)
    const rows = this.database
      .prepare(`SELECT * FROM projects${where} ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`)
      .all(...values, limit, offset) as Row[]
    return pageOf(
      rows.map(row => this.project(row)),
      total,
      offset,
    )
  }

  listForTask(taskId: string): Project[] {
    const rows = this.database
      .prepare(`SELECT * FROM projects WHERE ${hasLink(PROJECT_TASK, 'projects.id')} ORDER BY name, id`)
      .all(taskId) as Row[]
    return rows.map(row => this.project(row))
  }

  setForTask(taskId: string, projectIds: number[]): void {
    const inverse = ['project_task_links', 'task_id', 'project_id'] as const
    const existing = new Set(this.listForTask(taskId).map(project => project.id))
    for (const id of projectIds) {
      if (this.read(id).retiredAt !== null && !existing.has(id)) throw new Error(`project ${id} is retired`)
    }
    replaceLinks(this.database, inverse, { id: taskId, values: projectIds })
  }

  read(id: number): Project {
    const row = this.database.prepare('SELECT * FROM projects WHERE id = ?').get(id) as Row | undefined
    if (!row) throw new Error(`project ${id} not found`)
    return this.project(row)
  }

  create(input: ProjectInput): Project {
    return this.database.transaction(() => {
      const at = now()
      const result = this.database
        .prepare('INSERT INTO projects (name, purpose, created_at, updated_at) VALUES (?, ?, ?, ?)')
        .run(required(input.name, 'name'), required(input.purpose, 'purpose'), at, at)
      return this.writeLinks(Number(result.lastInsertRowid), input)
    })
  }

  update(input: ProjectUpdate): Project {
    return this.database.transaction(() => {
      const current = this.active(input.id)
      this.database
        .prepare('UPDATE projects SET name = ?, purpose = ?, updated_at = ? WHERE id = ?')
        .run(required(input.name ?? current.name, 'name'), required(input.purpose ?? current.purpose, 'purpose'), now(), input.id)
      return this.writeLinks(input.id, input)
    })
  }

  retire(id: number): Project {
    this.read(id)
    const at = now()
    this.database.prepare('UPDATE projects SET retired_at = ?, updated_at = ? WHERE id = ? AND retired_at IS NULL').run(at, at, id)
    return this.read(id)
  }

  private active(id: number): Project {
    const project = this.read(id)
    if (project.retiredAt !== null) throw new Error(`project ${id} is retired`)
    return project
  }

  private writeLinks(id: number, input: ProjectUpdate | ProjectInput): Project {
    if (input.taskIds !== undefined) replaceLinks(this.database, PROJECT_TASK, { id, values: input.taskIds })
    if (input.repos !== undefined) replaceLinks(this.database, PROJECT_REPO, { id, values: input.repos })
    return this.read(id)
  }

  private project(row: Row): Project {
    const id = Number(row.id)
    return {
      id,
      name: String(row.name),
      purpose: String(row.purpose),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      retiredAt: row.retired_at === null ? null : String(row.retired_at),
      taskIds: linksFor(this.database, PROJECT_TASK, id),
      repos: linksFor(this.database, PROJECT_REPO, id),
    }
  }
}

function required(value: string, name: string): string {
  const text = value.trim()
  if (!text) throw new Error(`${name} is required`)
  const limit = name === 'name' ? 160 : 4000
  if (text.length > limit) throw new Error(`${name} must be at most ${limit} characters`)
  return text
}

function projectFilters(scope: ProjectScope): { where: string; values: string[] } {
  const filters: string[] = scope.includeRetired ? [] : ['retired_at IS NULL']
  const values: string[] = []
  for (const [link, value] of [
    [PROJECT_TASK, scope.taskId],
    [PROJECT_REPO, scope.repo],
  ] as const) {
    if (value === undefined) continue
    filters.push(hasLink(link, 'projects.id'))
    values.push(value)
  }
  return { where: filters.length ? ` WHERE ${filters.join(' AND ')}` : '', values }
}
