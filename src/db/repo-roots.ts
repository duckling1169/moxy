import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

export function storedRepoRoots(path: string): string[] | null {
  if (!existsSync(path)) return []
  const database = new DatabaseSync(path, { readOnly: true, timeout: 0 })
  try {
    const tables = database
      .prepare('SELECT name FROM sqlite_schema WHERE type = ?')
      .all('table')
      .map(row => row.name)
    return ['tasks', 'workers', 'project_notes']
      .filter(table => tables.includes(table))
      .flatMap(table =>
        database
          .prepare(`SELECT DISTINCT repo_root FROM ${table} WHERE repo_root IS NOT NULL`)
          .all()
          .map(row => String(row.repo_root)),
      )
  } catch (error) {
    if ((error as { errcode?: number }).errcode === 5) return null
    throw error
  } finally {
    database.close()
  }
}
