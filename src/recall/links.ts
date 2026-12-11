import type { Database } from '../db/database.js'

type Link = readonly [table: string, owner: string, target: string]
export const NOTE_TASK: Link = ['note_task_links', 'note_id', 'task_id']
export const NOTE_PROJECT: Link = ['note_project_links', 'note_id', 'project_id']
export const NOTE_REPO: Link = ['note_repo_links', 'note_id', 'repo_root']
export const PROJECT_TASK: Link = ['project_task_links', 'project_id', 'task_id']
export const PROJECT_REPO: Link = ['project_repo_links', 'project_id', 'repo_root']

export function linksFor<T extends number | string>(db: Database, link: Link, id: number): T[] {
  const [table, owner, target] = link
  return db
    .prepare(`SELECT ${target} FROM ${table} WHERE ${owner} = ? ORDER BY ${target}`)
    .all(id)
    .map(row => row[target] as T)
}

export function replaceLinks(db: Database, link: Link, input: { id: number | string; values: ReadonlyArray<number | string> }): void {
  const [table, owner, target] = link
  db.prepare(`DELETE FROM ${table} WHERE ${owner} = ?`).run(input.id)
  const insert = db.prepare(`INSERT INTO ${table} (${owner}, ${target}) VALUES (?, ?)`)
  for (const value of new Set(input.values)) insert.run(input.id, value)
}

export function hasLink(link: Link, ownerExpr: string): string {
  const [table, owner, target] = link
  return `EXISTS (SELECT 1 FROM ${table} WHERE ${owner} = ${ownerExpr} AND ${target} = ?)`
}
