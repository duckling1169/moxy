import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { Database } from './database.js'

export function repoRoots(database: Pick<Database, 'prepare'>): string[] {
  const tables = database
    .prepare('SELECT name FROM sqlite_schema WHERE type = ?')
    .all('table')
    .map(row => row.name)
  const repoTables = ['tasks', 'workers', 'merges', 'task_repo_links', 'note_repo_links', 'project_repo_links']
  const roots = repoTables
    .filter(table => tables.includes(table))
    .flatMap(table =>
      database
        .prepare(`SELECT DISTINCT repo_root FROM ${table} WHERE repo_root IS NOT NULL`)
        .all()
        .map(row => String(row.repo_root)),
    )
  return [...new Set(roots)]
}

export function storedRepoRoots(path: string): string[] | null {
  if (!existsSync(path)) return []
  const database = new DatabaseSync(path, { readOnly: true, timeout: 0 })
  try {
    return repoRoots(database)
  } catch (error) {
    if ((error as { errcode?: number }).errcode === 5) return null
    throw error
  } finally {
    database.close()
  }
}
